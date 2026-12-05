const db = require('./db');
const { hashPassword } = require('./auth');

// Creates the original demo account once, so the app can be tried straight away.
module.exports = async function seed() {
  if (process.env.NODE_ENV === 'production') return;

  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get('wildvoyage');
  if (!exists) {
    db.prepare('INSERT INTO users (name, username, email, password_hash) VALUES (?, ?, ?, ?)')
      .run('Wild Voyage Demo', 'wildvoyage', 'demo@wildvoyage.local', await hashPassword('Voyage@2026'));
  }
};
