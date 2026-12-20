const { generateAIResponse } = require('../tools/chatbot');
const { getSessionHistory, addMessage, createSession, getSessionOwner } = require('../models/chatModel');
const supabase = require('../config/supabaseClient');
const { HumanMessage, AIMessage, SystemMessage } = require("@langchain/core/messages");

const { buildSystemPrompt } = require('../prompts/systemPrompt');

const MAX_MESSAGE_LENGTH = 2000;
const DEFAULT_TIME_ZONE = process.env.DEFAULT_TIME_ZONE || 'UTC';

// Returns the client's IANA time zone if valid, otherwise the default.
const resolveTimeZone = (timeZone) => {
    if (typeof timeZone !== 'string' || !timeZone) return DEFAULT_TIME_ZONE;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone });
        return timeZone;
    } catch {
        return DEFAULT_TIME_ZONE;
    }
};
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

        // System prompt (in the user's time zone)
        const timeZone = resolveTimeZone(req.body.timeZone);
        const systemPrompt = new SystemMessage(buildSystemPrompt({ timeZone }));

        const inputForAI = [systemPrompt, ...chatHistory, new HumanMessage(message)];

        const aiReply = await generateAIResponse(inputForAI, { userId, timeZone });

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

module.exports = { handleChat, startSession, getTasks, getSessionMessages, resolveTimeZone };