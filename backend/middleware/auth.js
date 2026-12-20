const supabase = require('../config/supabaseClient');

// Verifies the Supabase access token sent as "Authorization: Bearer <token>"
// and attaches the authenticated user to req.user.
// The user ID must always come from here, never from the request body or query.
const requireAuth = async (req, res, next) => {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');

    if (scheme !== 'Bearer' || !token) {
        return res.status(401).json({ error: 'Missing or invalid Authorization header.' });
    }

    try {
        const { data, error } = await supabase.auth.getUser(token);
        if (error || !data?.user) {
            return res.status(401).json({ error: 'Invalid or expired session.' });
        }
        req.user = data.user;
        next();
    } catch (err) {
        console.error('Auth Error:', err);
        return res.status(401).json({ error: 'Invalid or expired session.' });
    }
};

module.exports = { requireAuth };
