require('dotenv').config();
const express = require('express');
const cors = require('cors');
const app = express();

const chatController = require('./controllers/chatController');
const { requireAuth } = require('./middleware/auth');
const { ipLimiter, chatLimiter } = require('./middleware/rateLimit');
const { deleteTask, toggleTaskCompletion } = require('./tools/taskTools');

const PORT = process.env.PORT || 10000;

const corsOptions = {
  origin: ['https://yugii.me', 'https://www.yugii.me', 'http://localhost:3000'],
  credentials: true
};

// Behind a reverse proxy (Render, Railway, Nginx...) set TRUST_PROXY to the
// number of proxies so rate limiting sees the real client IP.
if (process.env.TRUST_PROXY) {
    app.set('trust proxy', Number(process.env.TRUST_PROXY));
}

app.use(cors(corsOptions));
app.use(ipLimiter);
app.use(express.json({ limit: '50kb' }));

app.get('/', (req, res) => {
    console.log('Hello AI world!');
    res.send('Hello AI world!');
});

// All routes below require a valid Supabase access token.
// The user ID is taken from the verified token (req.user), never from the client.

// Create the session
app.post('/sessions', requireAuth, chatController.startSession);

// Get the chat history for the session
app.get('/sessions/:sessionId/messages', requireAuth, chatController.getSessionMessages);

// Send a message
app.post('/chat', requireAuth, chatLimiter, chatController.handleChat);

// get the tasks list
app.get('/tasks', requireAuth, chatController.getTasks);

// delete a specific task that wasn't supposed to be added
app.delete('/tasks/:id', requireAuth, async (req, res) => {
    const { id } = req.params;

    try {
        await deleteTask(req.user.id, id);
        res.json({ success: true });
    } catch (error) {
        console.error("Task Update Error:", error);
        res.status(500).json({ error: "Could not update the task." });
    }
});

// toggle a specific task on completion
app.patch('/tasks/:id/toggle', requireAuth, async (req, res) => {
    const { id } = req.params;

    try {
        const isCompleted = await toggleTaskCompletion(req.user.id, id);
        res.json({ success: true, is_completed: isCompleted });
    } catch (error) {
        console.error("Task Update Error:", error);
        res.status(500).json({ error: "Could not update the task." });
    }
});

// Keep-Alive Endpoint
app.get('/ping', (req, res) => {
    res.status(200).send('Pong');
});

if (require.main === module) {
    app.listen(PORT, '0.0.0.0', () => {
        console.log(`Server running on port ${PORT}`);
    });
}

module.exports = app;
