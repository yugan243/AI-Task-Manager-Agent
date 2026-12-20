// Unit tests for the agent's tools: they must act only for the user
// passed in the run config, never for a user chosen by the model.
jest.mock('../config/supabaseClient', () => ({}));
jest.mock('../tools/taskTools', () => ({
    addTask: jest.fn().mockResolvedValue('added'),
    listTasks: jest.fn().mockResolvedValue('- [1] Buy milk'),
    completeTask: jest.fn().mockResolvedValue('completed'),
}));

process.env.GOOGLE_API_KEY_POOL = process.env.GOOGLE_API_KEY_POOL || 'test-key';

const { tools } = require('../tools/chatbot');
const { addTask, listTasks, completeTask } = require('../tools/taskTools');

const byName = (name) => tools.find(t => t.name === name);
const config = { configurable: { userId: 'user-123', timeZone: 'Asia/Colombo' } };

describe('Agent tools', () => {
    beforeEach(() => jest.clearAllMocks());

    it('add_task uses the user and time zone from the run config', async () => {
        await byName('add_task').invoke({ taskContent: 'Gym', dueDate: '2026-12-21T17:00:00+05:30' }, config);
        expect(addTask).toHaveBeenCalledWith('user-123', 'Gym', '2026-12-21T17:00:00+05:30', 'Asia/Colombo');
    });

    it('list_tasks uses the user and time zone from the run config', async () => {
        await byName('list_tasks').invoke({}, config);
        expect(listTasks).toHaveBeenCalledWith('user-123', 'Asia/Colombo');
    });

    it('complete_task uses the user from the run config', async () => {
        await byName('complete_task').invoke({ task_id: 'abc' }, config);
        expect(completeTask).toHaveBeenCalledWith('user-123', 'abc');
    });

    it('refuses to run without an authenticated user', async () => {
        await expect(byName('list_tasks').invoke({}, {})).rejects.toThrow('authenticated user');
        expect(listTasks).not.toHaveBeenCalled();
    });
});
