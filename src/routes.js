const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('./db');
const { signToken, requireAuth, hashPassword, checkPassword } = require('./auth');
const { PLACES, estimate } = require('./estimate');

const router = express.Router();

const USER_RE = /^[A-Za-z0-9_.]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9 ()-]{3,20}$/;
const CHECK_ITEMS = [
  'Valid ID and booking confirmations',
  'Charger, power bank and offline maps',
  'Medicines and a basic first-aid kit',
  'Weather-appropriate clothes and rain gear',
  'Cash in small notes plus a card or UPI',
  'Emergency numbers saved (see Emergency page)'
];

// Wraps async handlers so thrown errors become JSON responses
const wrap = fn => (req, res) =>
  Promise.resolve(fn(req, res)).catch(e =>
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Server error. Please try again.' }));

const bad = msg => Object.assign(new Error(msg), { status: 400 });
const clampInt = (v, min, max, def) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const publicUser = u => ({ id: u.id, name: u.name, username: u.username, email: u.email });
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (_req, res) => res.status(429).json({ error: 'Too many sign-in attempts. Please try again in 15 minutes.' })
});

// ---------- places (public) ----------
router.get('/places', (req, res) => res.json(PLACES));

// ---------- accounts ----------
router.post('/auth/register', wrap(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const username = String(req.body?.username || '').trim();
  const email = String(req.body?.email || '').trim();
  const password = String(req.body?.password || '');

  if (!name || !username || !email || !password) throw bad('Please fill in all fields.');
  if (!USER_RE.test(username)) throw bad('Username must be 3 to 20 letters, numbers, dots or underscores.');
  if (!EMAIL_RE.test(email)) throw bad('Enter a valid email address.');
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))
    throw bad('Password must be at least 8 characters and include a letter and a number.');
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw bad('That username is already taken.');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw bad('An account with that email already exists.');

  const info = db.prepare('INSERT INTO users (name, username, email, password_hash) VALUES (?, ?, ?, ?)')
    .run(name, username, email, await hashPassword(password));
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
}));

router.post('/auth/login', loginLimiter, wrap(async (req, res) => {
  const identifier = String(req.body?.identifier || '').trim();
  const password = String(req.body?.password || '');
  const user = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(identifier, identifier);
  if (!user || !(await checkPassword(password, user.password_hash)))
    throw Object.assign(new Error('Invalid username or password. Please try again.'), { status: 401 });
  res.json({ token: signToken(user), user: publicUser(user) });
}));

router.get('/auth/me', requireAuth, wrap((req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) throw Object.assign(new Error('Please sign in.'), { status: 401 });
  res.json({ user: publicUser(user) });
}));

// ---------- emergency contacts ----------
router.get('/contacts', requireAuth, wrap((req, res) => {
  res.json(db.prepare('SELECT id, name, phone FROM contacts WHERE user_id = ? ORDER BY id').all(req.user.id));
}));

router.post('/contacts', requireAuth, wrap((req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 60);
  const phone = String(req.body?.phone || '').trim();
  if (!name || !phone) throw bad('Please enter a name and a phone number.');
  if (!PHONE_RE.test(phone)) throw bad('Enter a valid phone number.');
  const info = db.prepare('INSERT INTO contacts (user_id, name, phone) VALUES (?, ?, ?)').run(req.user.id, name, phone);
  res.status(201).json({ id: info.lastInsertRowid, name, phone });
}));

router.delete('/contacts/:id', requireAuth, wrap((req, res) => {
  db.prepare('DELETE FROM contacts WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  res.status(204).end();
}));

// ---------- saved trip and checklist ----------
router.get('/trip', requireAuth, wrap((req, res) => {
  const t = db.prepare('SELECT * FROM trips WHERE user_id = ?').get(req.user.id);
  const checked = {};
  db.prepare('SELECT item, checked FROM checklist WHERE user_id = ?').all(req.user.id)
    .forEach(r => { checked[r.item] = !!r.checked; });
  res.json({
    route: t ? { from: t.from_place, to: t.to_place, travellers: t.travellers, days: t.days,
                 budget: t.budget, ecoMode: !!t.eco_mode } : null,
    checked
  });
}));

router.put('/trip', requireAuth, wrap((req, res) => {
  const b = req.body || {};
  db.prepare(`
    INSERT INTO trips (user_id, from_place, to_place, travellers, days, budget, eco_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      from_place = excluded.from_place, to_place = excluded.to_place,
      travellers = excluded.travellers, days = excluded.days,
      budget = excluded.budget, eco_mode = excluded.eco_mode`)
    .run(req.user.id, String(b.from || ''), String(b.to || ''),
         clampInt(b.travellers, 1, 50, 2), clampInt(b.days, 1, 30, 3),
         clampInt(b.budget, 0, 100000000, 0), b.ecoMode ? 1 : 0);
  res.json({ ok: true });
}));

router.put('/checklist/:item', requireAuth, wrap((req, res) => {
  const item = req.params.item;
  if (!CHECK_ITEMS.includes(item)) throw bad('Unknown checklist item.');
  db.prepare(`
    INSERT INTO checklist (user_id, item, checked) VALUES (?, ?, ?)
    ON CONFLICT(user_id, item) DO UPDATE SET checked = excluded.checked`)
    .run(req.user.id, item, req.body?.checked ? 1 : 0);
  res.json({ ok: true });
}));

// ---------- trip estimate (budget, transport, tips) ----------
router.post('/estimate', wrap((req, res) => {
  const b = req.body || {};
  res.json(estimate({
    from: b.from, to: b.to,
    travellers: clampInt(b.travellers, 1, 50, 2),
    days: clampInt(b.days, 1, 30, 3),
    budget: clampInt(b.budget, 0, 100000000, 0),
    sustainable: !!b.sustainable
  }));
}));

module.exports = router;
