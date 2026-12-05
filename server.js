const path = require('path');
const express = require('express');
const seed = require('./src/seed');

const app = express();
app.use(express.json({ limit: '50kb' }));

if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

// Frontend (single page) served from /public
app.use(express.static(path.join(__dirname, 'public')));

// REST API
app.use('/api', require('./src/routes'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

const PORT = process.env.PORT || 3000;
seed().then(() => {
  app.listen(PORT, () => console.log(`Wild Voyage running on http://localhost:${PORT}`));
});
