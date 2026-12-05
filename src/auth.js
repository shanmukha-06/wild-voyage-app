const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

if (!process.env.JWT_SECRET) {
  console.warn('JWT_SECRET is not set: using a development secret. Set it before deploying.');
}
const SECRET = process.env.JWT_SECRET || 'dev-only-secret-change-me';

const signToken = user =>
  jwt.sign({ id: user.id, username: user.username }, SECRET, { expiresIn: '7d' });

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please sign in.' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch (e) {
    res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
  }
}

const hashPassword = password => bcrypt.hash(password, 12);
const checkPassword = (password, hash) => bcrypt.compare(password, hash);

module.exports = { signToken, requireAuth, hashPassword, checkPassword };
