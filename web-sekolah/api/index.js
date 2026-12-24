const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { createClient } = require('@supabase/supabase-js');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const app = express();
app.disable('x-powered-by');

// CORS: only origins listed in FRONTEND_URL (comma-separated for multiple).
// If FRONTEND_URL is unset, no cross-origin browser access is allowed
// (same-origin and non-browser requests without an Origin header still work).
const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '10kb' }));

// Supabase (service key stays server-side only; never expose it to clients).
// Created lazily so a missing env var yields a clear 500 instead of a
// cold-start crash that also takes /health down.
let supabase = null;
function getSupabase() {
  if (!supabase) {
    supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SECRET_KEY
    );
  }
  return supabase;
}

function missingEnv() {
  return ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'JWT_ACCESS_SECRET'].filter(
    (name) => !process.env[name]
  );
}

// Health
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Throttle login attempts per IP to slow down credential stuffing.
// Note: on serverless this counter is per-instance, so it is a speed bump,
// not a hard guarantee.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts, please try again later' },
});

// Dummy hash so "user not found" takes about as long as "wrong password"
// and does not leak which emails are registered via timing.
const DUMMY_HASH =
  '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Auth
app.post('/api/auth/login', loginLimiter, async (req, res) => {
  try {
    const missing = missingEnv();
    if (missing.length > 0) {
      console.error(`Missing required env: ${missing.join(', ')}`);
      return res
        .status(500)
        .json({ error: `Server misconfiguration: ${missing.join(', ')} is not set` });
    }

    const { email, password } = req.body || {};
    if (
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      email.trim().length === 0 ||
      email.trim().length > 254 ||
      !EMAIL_RE.test(email.trim()) ||
      password.length === 0 ||
      password.length > 128
    ) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const { data: user, error } = await getSupabase()
      .from('users')
      .select('id, email, password')
      .eq('email', email.trim())
      .maybeSingle();

    if (error) {
      console.error('Login query failed:', error.message);
      return res.status(500).json({ error: 'Internal server error' });
    }

    const valid = await bcrypt.compare(
      password,
      user ? user.password : DUMMY_HASH
    );
    if (!user || !valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign({ id: user.id }, process.env.JWT_ACCESS_SECRET, {
      expiresIn: '1h',
      algorithm: 'HS256',
    });

    // Never return the password hash (or any other user columns).
    return res.json({
      status: 'success',
      data: {
        user: { id: user.id, email: user.email },
        accessToken: token,
      },
    });
  } catch (err) {
    console.error('Login failed:', err.message);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// All other routes
app.all('*', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.message === 'Not allowed by CORS') {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  console.error('Unhandled error:', err && err.message);
  return res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;
