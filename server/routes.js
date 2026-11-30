import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { User, Workspace, Task, Message } from './models.js';
import { sign, requireAuth } from './auth.js';
import { summarize } from './ai.js';

const r = Router();

// wraps async handlers so errors become JSON responses instead of crashing
const wrap = (fn) => (req, res) =>
  fn(req, res).catch((e) => {
    if (e.name === 'CastError') return res.status(404).json({ error: 'Not found' });
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  });

// ---------- Auth ----------
// Lightweight per-IP throttling: only FAILED attempts count, a successful login resets it.
// Use a shared store (e.g. Redis) before running multiple backend instances in production.
const authAttempts = new Map();
const WINDOW = 15 * 60 * 1000;
const MAX_FAILS = 20;
function entryFor(ip) {
  const now = Date.now();
  let e = authAttempts.get(ip);
  if (!e || now > e.resetAt) { e = { count: 0, resetAt: now + WINDOW }; authAttempts.set(ip, e); }
  return e;
}
function authRateLimit(req, res, next) {
  if (entryFor(req.ip).count >= MAX_FAILS)
    return res.status(429).json({ error: 'Too many failed attempts. Please try again in 15 minutes.' });
  next();
}
const recordFail = (req) => { entryFor(req.ip).count += 1; };
const recordSuccess = (req) => authAttempts.delete(req.ip);

const cleanEmail = (value) => String(value || '').trim().toLowerCase();
const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

r.post('/auth/register', authRateLimit, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = cleanEmail(req.body.email);
  const password = String(req.body.password || '');
  if (name.length < 2 || name.length > 40)
    return res.status(400).json({ error: 'Name must be between 2 and 40 characters' });
  if (!validEmail(email) || email.length > 254)
    return res.status(400).json({ error: 'Please enter a valid email address' });
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72)
    return res.status(400).json({ error: 'Password must be at least 8 characters and no more than 72 bytes' });
  try {
    const user = await User.create({ name, email, password: await bcrypt.hash(password, 12) });
    recordSuccess(req);
    return res.status(201).json({ token: sign(user), user: { id: String(user._id), name: user.name, email: user.email } });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: 'This email is already registered' });
    throw e;
  }
}));

const escapeRegex = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isBcrypt = (h) => typeof h === 'string' && /^\$2[aby]\$/.test(h);

// Accounts made by older versions may have a mixed-case email or a non-bcrypt password.
// Find them anyway; if the password was stored in an old format and matches, upgrade it to bcrypt.
async function checkPassword(user, password) {
  if (isBcrypt(user.password)) return bcrypt.compare(password, user.password);
  const a = Buffer.from(String(user.password || ''));
  const b = Buffer.from(password);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (ok) { user.password = await bcrypt.hash(password, 12); await user.save(); }
  return ok;
}

r.post('/auth/login', authRateLimit, wrap(async (req, res) => {
  const email = cleanEmail(req.body.email);
  const password = String(req.body.password || '');
  if (!validEmail(email) || !password)
    return res.status(400).json({ error: 'Enter your email and password' });
  const user = (await User.findOne({ email }))
    || (await User.findOne({ email: new RegExp('^' + escapeRegex(email) + '$', 'i') }));
  if (!user || !(await checkPassword(user, password))) {
    recordFail(req);
    if (process.env.NODE_ENV !== 'production')
      console.warn('[login failed]', email, user ? 'wrong password' : 'no account with this email');
    return res.status(401).json({ error: 'Incorrect email or password' });
  }
  recordSuccess(req);
  return res.json({ token: sign(user), user: { id: String(user._id), name: user.name, email: user.email } });
}));

r.get('/auth/me', requireAuth, wrap(async (req, res) => {
  const user = await User.findById(req.user.id).select('name email');
  if (!user) return res.status(401).json({ error: 'Account no longer exists. Please log in again.' });
  res.json({ user: { id: String(user._id), name: user.name, email: user.email } });
}));

// ---------- Workspaces ----------
r.get('/workspaces', requireAuth, wrap(async (req, res) => {
  res.json(await Workspace.find({ members: req.user.id }).select('name code members').sort('-updatedAt'));
}));

r.post('/workspaces', requireAuth, wrap(async (req, res) => {
  if (!req.body.name?.trim()) return res.status(400).json({ error: 'Give the workspace a name' });
  const ws = await Workspace.create({
    name: req.body.name,
    code: crypto.randomBytes(3).toString('hex').toUpperCase(),
    owner: req.user.id,
    members: [req.user.id],
  });
  res.json(ws);
}));

r.post('/workspaces/join', requireAuth, wrap(async (req, res) => {
  const ws = await Workspace.findOneAndUpdate(
    { code: (req.body.code || '').trim().toUpperCase() },
    { $addToSet: { members: req.user.id } },
    { new: true }
  );
  if (!ws) return res.status(404).json({ error: 'No workspace found for this code' });
  res.json(ws);
}));

r.get('/workspaces/:id', requireAuth, wrap(async (req, res) => {
  const ws = await Workspace.findOne({ _id: req.params.id, members: req.user.id }).populate('members', 'name');
  if (!ws) return res.status(404).json({ error: 'Workspace not found' });
  const messages = (await Message.find({ workspace: ws._id }).sort('-createdAt').limit(100)).reverse();
  res.json({ workspace: ws, tasks: await Task.find({ workspace: ws._id }).sort('createdAt'), messages });
}));

r.post('/workspaces/:id/summary', requireAuth, wrap(async (req, res) => {
  const ws = await Workspace.findOne({ _id: req.params.id, members: req.user.id });
  if (!ws) return res.status(404).json({ error: 'Workspace not found' });
  if (!ws.notes.trim()) return res.json({ summary: 'The notes are empty. Write something first.' });
  res.json({ summary: await summarize(ws.notes) });
}));

export default r;
