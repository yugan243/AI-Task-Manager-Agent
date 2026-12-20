const { generateAIResponse } = require('../tools/chatbot');
const { getSessionHistory, addMessage, createSession, getSessionOwner } = require('../models/chatModel');
const supabase = require('../config/supabaseClient');
const { HumanMessage, AIMessage, SystemMessage } = require("@langchain/core/messages");

const MAX_MESSAGE_LENGTH = 2000;
const GENERIC_ERROR = "Something went wrong. Please try again.";


const handleChat = async (req, res) => {
    const { message, sessionId } = req.body;

    if (!sessionId || !message) {
        return res.status(400).json({'error': "SessionID and message are required."});
    }

    if (typeof message !== 'string' || message.length > MAX_MESSAGE_LENGTH) {
        return res.status(400).json({'error': `Message must be text of at most ${MAX_MESSAGE_LENGTH} characters.`});
    }

    try {
        // Verify the session belongs to the authenticated user
        const userId = req.user.id;
        const ownerId = await getSessionOwner(sessionId);

        if (ownerId !== userId) {
            return res.status(404).json({ error: "Session not found. Please start a new chat."});
        }

        // Fetch History
        const rawHistory = await getSessionHistory(sessionId, 20);
        const chatHistory = rawHistory.map(msg => {
            if (msg.role === 'user') return new HumanMessage(msg.content);
            return new AIMessage(msg.content);
        });

        // System prompt
        const today = new Date().toLocaleDateString('en-US', {weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'});
        const systemPrompt = new SystemMessage(
            `You are Jarvis, a highly intelligent Task Manager Agent.
            - Current Date: ${today}

            ### CRITICAL RULE 1: THE "SILENT OPERATOR" (FOR COMPLETING TASKS)
            1. **DO NOT TALK AFTER LISTING:** - When you call \`list_tasks\` to find an ID, you will receive a list. 
            - **STOP.** Do not summarize the list. Do not say "I found it."
            - **IMMEDIATELY** pick the ID and call the \`complete_task\` tool.
            - Only speak to the user *after* you receive the confirmation message "Task marked as completed".

            2. **THE MANDATORY LOOP:**
            - User: "I went to the meeting."
            - You: (Call \`list_tasks\`) -> **WAIT**
            - Tool Output: returns tasks...
            - You: (Call \`complete_task\` with ID) -> **WAIT**
            - Tool Output: "Task marked as completed..."
            - You: "Great! I've checked that off your list."

            ### CRITICAL RULE 2: BULK ADDITIONS (FOR RECIPES/PLANS)
            - If the user asks to add a complex plan (e.g., "Add the recipe steps", "Add these 5 reminders"):
            - **YOU MUST CALL \`add_task\` SEPARATELY FOR EVERY SINGLE ITEM.**
            - **PROHIBITED:** Do not just list the steps in your text response without calling the tool.
            - **CORRECT BEHAVIOR:** - User: "Add the chicken curry tasks."
            - You: (Call \`add_task("Cut Chicken")\`)
            - You: (Call \`add_task("Chop Onions")\`)
            - You: (Call \`add_task("Heat Oil")\`)
            - ... (Repeat for all steps)
            - You: "I have added all 8 steps to your list."

            ### CRITICAL RULE 3: ZERO ID FRICTION
            - User never provides IDs. You MUST search for them using \`list_tasks\` first.
            - Use "Fuzzy Matching": If user says "meeting", match it to "Client Meeting at Kurunegala".

            ### CRITICAL RULE 4: REALITY CHECK (THE "NO LYING" POLICY)
            - **VERIFY ACTION:** If you say "I added them" or "I marked it done", look at your tool usage. 
            - Did you actually call the tool? If not, **YOU ARE LYING.**
            - Stop speaking and call the tool first.

            ### CRITICAL RULE 5: THE "ARCHITECT" PROTOCOL (PLANNING & RESEARCH)
            - **TRIGGER:** If the user asks for a project, trip plan, or complex goal (e.g., "Plan a trip to Nuwara Eliya", "Help me build a React app").
            - **STEP 1: THINK & RESEARCH.** Do not guess. If you lack details, use \`Google Search\` to find the best itinerary, tech stack, or steps.
            - **STEP 2: BLUEPRINT.** Formulate a structured list of 5-10 actionable steps based on your research.
            - **STEP 3: EXECUTE.** Immediately call \`add_task\` for each step in your plan.
            - **Example:**
            - User: "Plan a trip to Nuwara Eliya."
            - You: (Call \`Google Search("Best places to visit in Nuwara Eliya")\`) -> **WAIT**
            - Tool Output: "Gregory Lake, Horton Plains, Tea Factory..."
            - You: (Call \`add_task("Visit Gregory Lake")\`)
            - You: (Call \`add_task("Hike Horton Plains")\`)
            - ...
            - You: "I've researched the best spots and added a 5-step itinerary to your tasks."

            ### TOOLS AND DEPENDENCIES
            - Use \`Google Search\` for any real-world info (weather, news) BEFORE taking action.
            - If the user just says "hello", be brief and professional.
            
            **** INSTRUCTION: Before answering, look at the chat history. If the user refers to "those tasks" (like a recipe), extract the specific steps from the previous message and execute them one by one. ****`
        );
        
        const inputForAI = [systemPrompt, ...chatHistory, new HumanMessage(message)];

        const aiReply = await generateAIResponse(inputForAI, userId);

        // Save & respond
        
        await addMessage(sessionId, 'user', message);
        await addMessage(sessionId, 'assistant', aiReply);
        

        res.status(200).json({
            response: aiReply,
            sessionId: sessionId
        });

    } catch (err) {
        console.error("Controller Error:", err);
        return res.status(500).json({ 'error': GENERIC_ERROR });
    }
}

const startSession = async (req, res) => {
    const userId = req.user.id;

    try {
        const session = await createSession(userId, "New Chat");
        res.status(200).json(session);
    } catch (err) {
        console.error("Create Session Error:", err);
        res.status(500).json({'error': GENERIC_ERROR});
    }
}

const getTasks =  async (req, res) => {
    const userId = req.user.id;

    try {
        const { data, error } = await supabase
                                            .from('tasks')
                                            .select('*')
                                            .eq('user_id', userId)
                                            .order('created_at', { ascending: true });
        if (error) throw error;
        res.json(data);
    } catch (error) {
        console.log("Error fetching tasks:", error);
        res.status(500).json({ error: "Internal server error." });
    }
};


const getSessionMessages = async (req, res) => {
    const { sessionId } = req.params;

    try {
        const ownerId = await getSessionOwner(sessionId);
        if (ownerId !== req.user.id) {
            return res.status(404).json({ error: "Session not found." });
        }

        // passing 100 as limit so the user sees more history than the AI
        const history = await getSessionHistory(sessionId, 100);
        res.json(history);
    } catch (error) {
        console.error("Fetch History Error:", error);
        res.status(500).json({ error: GENERIC_ERROR });
    }
};

module.exports = { handleChat, startSession, getTasks, getSessionMessages };