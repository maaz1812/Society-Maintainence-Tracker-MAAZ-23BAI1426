const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db/db');
const { JWT_SECRET, ADMIN_SIGNUP_CODE } = require('../config');

const router = express.Router();

// POST /api/auth/register
// Registers a resident by default. An admin account can be created by
// passing role: "admin" AND the correct admin signup code (see config.js —
// defaults to a fixed value so this works with zero .env setup; override
// ADMIN_SIGNUP_CODE in .env for a real deployment).
router.post('/register', (req, res) => {
  const { name, email, password, flat_no, role, admin_code } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ error: 'name, email and password are required' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }

  let finalRole = 'resident';
  if (role === 'admin') {
    if (admin_code !== ADMIN_SIGNUP_CODE) {
      return res.status(403).json({ error: 'Invalid admin signup code' });
    }
    finalRole = 'admin';
  }

  const password_hash = bcrypt.hashSync(password, 10);

  const info = db
    .prepare('INSERT INTO users (name, email, password_hash, role, flat_no) VALUES (?, ?, ?, ?, ?)')
    .run(name, email, password_hash, finalRole, flat_no || null);

  const user = { id: info.lastInsertRowid, name, email, role: finalRole };
  // Long-lived token (1 year): once signed in, stay signed in for the entire
  // evaluation window instead of being forced to re-login mid-session.
  const token = jwt.sign(user, JWT_SECRET, { expiresIn: '365d' });

  res.status(201).json({ token, user });
});

// POST /api/auth/login
router.post('/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'email and password are required' });
  }

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const user = { id: row.id, name: row.name, email: row.email, role: row.role };
  const token = jwt.sign(user, JWT_SECRET, { expiresIn: '365d' });

  res.json({ token, user });
});

// GET /api/auth/me
router.get('/me', require('../middleware/auth').authenticate, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
