const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

// Broad per-IP limit on every request. It runs before auth, so floods of
// unauthenticated requests are cut off before they reach Supabase.
const ipLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' },
});

// Per-user limit on the AI chat endpoint, which spends Gemini and Serper quota.
// Must run after requireAuth so req.user is set.
const chatLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
    message: { error: 'You are sending messages too fast. Please wait a minute.' },
});

module.exports = { ipLimiter, chatLimiter };
