const express = require('express');
const cors = require('cors');
const app = express();

const chatController = require('./controllers/chatController');
const { requireAuth } = require('./middleware/auth');
const { deleteTask, toggleTaskCompletion } = require('./tools/taskTools');

const PORT = process.env.PORT || 10000;

const corsOptions = {
  origin: ['https://yugii.me', 'https://www.yugii.me', 'http://localhost:3000'],
  credentials: true
};

app.use(cors(corsOptions));

app.use(express.json());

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
app.post('/chat', requireAuth, chatController.handleChat);

// get the tasks list
app.get('/tasks', requireAuth, chatController.getTasks);

// delete a specific task that wasn't supposed to be added
app.delete('/tasks/:id', requireAuth, async (req, res) => {
    const { id } = req.params;

    try {
        await deleteTask(req.user.id, id);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// toggle a specific task on completion
app.patch('/tasks/:id/toggle', requireAuth, async (req, res) => {
    const { id } = req.params;
    const { currentStatus } = req.body;

    try {
        await toggleTaskCompletion(req.user.id, id, currentStatus);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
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
