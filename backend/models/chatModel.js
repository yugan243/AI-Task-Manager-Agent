const supabase = require('../config/supabaseClient');

// 1. Create a new Chat Session
const createSession = async (userId, title) => {
    const { data, error } = await supabase
                                          .from('chat_sessions')
                                          .insert([{ user_id:userId, title:title }])
                                          .select()
                                          .single();

    if (error) throw error;
    return data;
}


// 2. Add message to the database
const addMessage = async (sessionId, role, content) => {
    const { data, error } = await supabase
                                          .from('messages')
                                          .insert([{ session_id:sessionId, role:role, content:content }])
                                          .select()
                                          .single();
    if (error) throw error;
    return data;
}

// 3. Get history for the AI context (Sliding window)
const getSessionHistory = async (sessionId, limit=20) => {
    const { data, error } = await supabase
                                          .from('messages')
                                          .select('*')
                                          .eq('session_id', sessionId)
                                          .order('created_at', { ascending: false })
                                          .limit(limit);
    if (error) throw error;
    
    const history = data.reverse().map(msg => ({ 
                                role: msg.role, 
                                content: msg.content 
    }));
    return history;
}

// 4. Get the owner of a session (null if it does not exist)
const getSessionOwner = async (sessionId) => {
    const { data, error } = await supabase
                                          .from('chat_sessions')
                                          .select('user_id')
                                          .eq('id', sessionId)
                                          .single();
    if (error || !data) return null;
    return data.user_id;
}

module.exports = { createSession, addMessage, getSessionHistory, getSessionOwner };