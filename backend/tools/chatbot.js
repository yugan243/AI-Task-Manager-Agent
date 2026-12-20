const { ChatGoogleGenerativeAI } = require("@langchain/google-genai");
const { DynamicStructuredTool } = require("@langchain/core/tools");
const z = require('zod');
const { StateGraph, MessagesAnnotation } = require("@langchain/langgraph");
const { ToolNode } = require("@langchain/langgraph/prebuilt");
const { addTask, listTasks, completeTask } = require('./taskTools');
const { searchInternet } = require('./searchTool');
const KeyManager = require('../config/keyPool');


// --- Tools ---
// Defined once at startup. Per-request values (userId, timeZone) are read from
// config.configurable, which LangGraph passes to every tool call.
const getContext = (config) => {
    const { userId, timeZone } = config?.configurable ?? {};
    if (!userId) throw new Error("Tool called without an authenticated user.");
    return { userId, timeZone };
};

const tools = [
    new DynamicStructuredTool({
        name: "add_task",
        description: "Adds a new task to the user's todo list. Extract the due date if mentioned.",
        schema: z.object({
            taskContent: z.string().describe("The content of the task to add"),
            dueDate: z.string().optional().describe("Optional ISO 8601 date-time with the user's UTC offset (e.g. 2026-12-21T17:00:00+05:30) if a time is mentioned.")
        }),
        func: async ({ taskContent, dueDate }, _runManager, config) => {
            const { userId, timeZone } = getContext(config);
            return await addTask(userId, taskContent, dueDate, timeZone);
        }
    }),
    new DynamicStructuredTool({
        name: "list_tasks",
        description: "Lists all pending tasks for the current user, with their IDs.",
        schema: z.object({}),
        func: async (_input, _runManager, config) => {
            const { userId, timeZone } = getContext(config);
            return await listTasks(userId, timeZone);
        }
    }),
    new DynamicStructuredTool({
        name: "complete_task",
        description: "Marks a task as completed using its ID. Call list_tasks first to find the ID.",
        schema: z.object({
            task_id: z.string().describe("The UUID of the task to complete")
        }),
        func: async ({ task_id }, _runManager, config) => {
            const { userId } = getContext(config);
            return await completeTask(userId, task_id);
        },
    }),
    new DynamicStructuredTool({
        name: "google_search",
        description: "Searches the internet for real-time info (weather, news, facts). Use this BEFORE adding a task if the user's request depends on external conditions (e.g., 'If it rains...').",
        schema: z.object({
            query: z.string().describe("The search query, e.g., 'weather in Colombo tomorrow'")
        }),
        func: async ({ query }) => await searchInternet(query)
    }),
];

const toolNode = new ToolNode(tools);

const shouldContinue = (state) => {
    const lastMessage = state.messages[state.messages.length - 1];
    return lastMessage.tool_calls?.length ? "tools" : "__end__";
};


// --- Agent graphs ---
// One compiled graph per (API key, model) pair, built on first use and reused.
const graphCache = new Map();

const getAgentGraph = ({ apiKey, modelName, debugId }) => {
    if (graphCache.has(debugId)) return graphCache.get(debugId);

    const model = new ChatGoogleGenerativeAI({
        apiKey,
        model: modelName,
        temperature: 0
    }).bindTools(tools);

    const agentNode = async (state) => {
        const response = await model.invoke(state.messages);
        return { messages: [response] };
    };

    const graph = new StateGraph(MessagesAnnotation)
        .addNode("agent", agentNode)
        .addNode("tools", toolNode)
        .addEdge("__start__", "agent")
        .addConditionalEdges("agent", shouldContinue, { tools: "tools", __end__: "__end__" })
        .addEdge("tools", "agent")
        .compile();

    graphCache.set(debugId, graph);
    return graph;
};

const isRateLimitError = (error) => {
    const message = error?.message ?? "";
    return message.includes("429") ||
           message.includes("quota") ||
           message.includes("Resource has been exhausted");
};


/**
 * Runs the agent on the chat history and returns the final reply text.
 * @param {Array} chatHistory LangChain messages (system prompt first)
 * @param {{ userId: string, timeZone?: string }} context authenticated user and their time zone
 */
const generateAIResponse = async (chatHistory, { userId, timeZone = 'UTC' }) => {
    // Total retries = Total Keys * Total Models (e.g. 10 keys * 2 models = 20 attempts)
    const maxAttempts = KeyManager.getMaxAttempts();

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const config = KeyManager.getCurrentConfig();

        try {
            console.log(`[Attempt ${attempt + 1}] Using: ${config.debugId}`);

            const graph = getAgentGraph(config);
            const finalState = await graph.invoke(
                { messages: chatHistory },
                { configurable: { userId, timeZone } }
            );

            // The key/model that worked stays active for the next request.
            return finalState.messages[finalState.messages.length - 1].content;

        } catch (error) {
            if (isRateLimitError(error)) {
                console.warn(`Quota hit on ${config.debugId}. Rotating to the next key/model...`);
                KeyManager.rotate();
                continue;
            }

            // Non-retryable error (logic bug, network down, etc.)
            console.error("Critical Error:", error);
            return "I encountered an internal system error.";
        }
    }

    return "System Overload: All available AI models are currently busy. Please try again in a few minutes.";
};

module.exports = { generateAIResponse, tools };
