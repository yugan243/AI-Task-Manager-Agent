const request = require('supertest');

// --- 1. MOCK SUPABASE (Keep this, it's perfect) ---
const mockSupabase = {
    from: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue({ data: { user_id: 'user-123' }, error: null }),
    insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    order: jest.fn().mockResolvedValue({ data: [], error: null }),
    auth: {
        // 'valid-token' belongs to user-123; anything else is rejected
        getUser: jest.fn(async (token) => {
            const users = { 'valid-token': 'user-123', 'spammer-token': 'user-456' };
            return users[token]
                ? { data: { user: { id: users[token] } }, error: null }
                : { data: { user: null }, error: new Error('invalid token') };
        })
    },
};
jest.mock('../config/supabaseClient', () => mockSupabase);

// --- 2. MOCK THE AI MODULE (The Smart Version) ---
jest.mock('../tools/chatbot', () => ({
    generateAIResponse: jest.fn()
}));

// --- 3. MOCK DATABASE MODELS ---
jest.mock('../models/chatModel', () => ({
    getSessionHistory: jest.fn().mockResolvedValue([]),
    addMessage: jest.fn().mockResolvedValue({ id: 1, content: "ok" }),
    createSession: jest.fn().mockResolvedValue({ id: "test-session", title: "Test Chat" }),
    // 'test-session' belongs to user-123, 'other-session' belongs to someone else
    getSessionOwner: jest.fn(async (id) => ({ 'test-session': 'user-123', 'other-session': 'user-999', 'spam-session': 'user-456' })[id] || null)
}));

const app = require('../server');
const { generateAIResponse } = require('../tools/chatbot');

describe('POST /chat Advanced Scenarios', () => {
    
    beforeEach(() => {
        jest.clearAllMocks();
    });

    // SCENARIO 1: Basic Chat
    it('should handle a simple greeting', async () => {
        // Program the mock to act like a Chatbot
        generateAIResponse.mockImplementation((history, userId) => {
            return Promise.resolve("Hello! I am Jarvis. How can I help?");
        });

        const res = await request(app)
            .post('/chat')
            .set('Authorization', 'Bearer valid-token')
            .send({
                sessionId: 'test-session',
                message: 'Hi there'
            });

        expect(res.statusCode).toEqual(200);
        expect(res.body.response).toContain("Hello! I am Jarvis");
    });

    // SCENARIO 2: Task Addition (Simulated)
    it('should respond correctly when adding a task', async () => {
        // Program the mock to act like it added a task
        generateAIResponse.mockImplementation((history, userId) => {
            // In a real test, we might check if 'history' contains the user prompt
            return Promise.resolve("I've added 'Buy Milk' to your task list.");
        });

        const res = await request(app)
            .post('/chat')
            .set('Authorization', 'Bearer valid-token')
            .send({
                sessionId: 'test-session',
                message: 'Add task to buy milk'
            });

        expect(res.statusCode).toEqual(200);
        expect(res.body.response).toContain("I've added");
        expect(res.body.response).toContain("Buy Milk");
    });

    // SCENARIO 3: Error Handling
    it('should handle AI failures gracefully', async () => {
        generateAIResponse.mockRejectedValue(new Error("Rate Limit Exceeded"));

        const res = await request(app)
            .post('/chat')
            .set('Authorization', 'Bearer valid-token')
            .send({
                sessionId: 'test-session',
                message: 'Crash me'
            });

        expect(res.statusCode).toEqual(500);
        // Internal error details must not leak to the client
        expect(res.body.error).toBe("Something went wrong. Please try again.");
    });
});

describe('Authentication & ownership', () => {

    beforeEach(() => {
        jest.clearAllMocks();
        generateAIResponse.mockResolvedValue("ok");
    });

    it('rejects requests without a token', async () => {
        const res = await request(app).post('/chat').send({ sessionId: 'test-session', message: 'Hi' });
        expect(res.statusCode).toEqual(401);
        expect(generateAIResponse).not.toHaveBeenCalled();
    });

    it('rejects requests with an invalid token', async () => {
        const res = await request(app)
            .get('/tasks')
            .set('Authorization', 'Bearer forged-token');
        expect(res.statusCode).toEqual(401);
    });

    it("does not let a user chat in someone else's session", async () => {
        const res = await request(app)
            .post('/chat')
            .set('Authorization', 'Bearer valid-token')
            .send({ sessionId: 'other-session', message: 'Hi' });
        expect(res.statusCode).toEqual(404);
        expect(generateAIResponse).not.toHaveBeenCalled();
    });

    it("does not let a user read someone else's chat history", async () => {
        const res = await request(app)
            .get('/sessions/other-session/messages')
            .set('Authorization', 'Bearer valid-token');
        expect(res.statusCode).toEqual(404);
    });

    it('ignores a userId sent by the client and uses the token user', async () => {
        const res = await request(app)
            .get('/tasks?userId=user-999')
            .set('Authorization', 'Bearer valid-token');
        expect(res.statusCode).toEqual(200);
        expect(mockSupabase.eq).toHaveBeenCalledWith('user_id', 'user-123');
        expect(mockSupabase.eq).not.toHaveBeenCalledWith('user_id', 'user-999');
    });

    it('passes the token user to the AI agent', async () => {
        await request(app)
            .post('/chat')
            .set('Authorization', 'Bearer valid-token')
            .send({ userId: 'user-999', sessionId: 'test-session', message: 'Hi' });
        expect(generateAIResponse).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ userId: 'user-123' }));
    });
});

describe('Abuse protection', () => {

    beforeEach(() => {
        jest.clearAllMocks();
        generateAIResponse.mockResolvedValue("ok");
    });

    it('rejects messages that are too long', async () => {
        const res = await request(app)
            .post('/chat')
            .set('Authorization', 'Bearer valid-token')
            .send({ sessionId: 'test-session', message: 'a'.repeat(2001) });
        expect(res.statusCode).toEqual(400);
        expect(generateAIResponse).not.toHaveBeenCalled();
    });

    it('rate limits a user who sends too many chat messages', async () => {
        const send = () => request(app)
            .post('/chat')
            .set('Authorization', 'Bearer spammer-token')
            .send({ sessionId: 'spam-session', message: 'spam' });

        for (let i = 0; i < 10; i++) {
            expect((await send()).statusCode).toEqual(200);
        }
        const res = await send();
        expect(res.statusCode).toEqual(429);
        expect(generateAIResponse).toHaveBeenCalledTimes(10);
    });
});

describe('Time zones', () => {
    const { resolveTimeZone } = require('../controllers/chatController');
    const { buildSystemPrompt } = require('../prompts/systemPrompt');

    it('accepts a valid IANA time zone', () => {
        expect(resolveTimeZone('Asia/Colombo')).toBe('Asia/Colombo');
    });

    it('falls back to UTC for invalid or missing time zones', () => {
        expect(resolveTimeZone('Mars/Olympus')).toBe('UTC');
        expect(resolveTimeZone(undefined)).toBe('UTC');
        expect(resolveTimeZone(42)).toBe('UTC');
    });

    it("puts the user's local date and time in the system prompt", () => {
        // 2026-12-20 22:00 UTC is already Monday 21 Dec, 03:30 in Colombo
        const prompt = buildSystemPrompt({ timeZone: 'Asia/Colombo', date: new Date('2026-12-20T22:00:00Z') });
        expect(prompt).toContain('Monday, December 21, 2026');
        expect(prompt).toContain('03:30');
        expect(prompt).toContain('Asia/Colombo');
    });

    it("passes the client's time zone to the agent", async () => {
        generateAIResponse.mockResolvedValue("ok");
        await request(app)
            .post('/chat')
            .set('Authorization', 'Bearer valid-token')
            .send({ sessionId: 'test-session', message: 'Hi', timeZone: 'Asia/Colombo' });
        expect(generateAIResponse).toHaveBeenLastCalledWith(expect.any(Array), { userId: 'user-123', timeZone: 'Asia/Colombo' });
    });
});
