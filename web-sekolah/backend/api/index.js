// Vercel entry point (see ../vercel.json).
// The actual serverless login API lives in web-sekolah/api/index.js;
// this file only re-exports it so the path referenced by vercel.json
// (api/index.js relative to this backend folder) really exists.
// All backend dependencies it needs (express, cors, express-rate-limit,
// @supabase/supabase-js, jsonwebtoken, bcryptjs) are already declared
// in ../package.json.
module.exports = require('../../api/index.js');
