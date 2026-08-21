const express = require('express');
const db = require('../db/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { sendEmail } = require('../utils/email');

const router = express.Router();

// GET /api/notices  (any authenticated user) - important/pinned notices first
router.get('/', authenticate, (req, res) => {
  const notices = db
    .prepare(
      `SELECT n.*, u.name as posted_by_name
       FROM notices n LEFT JOIN users u ON u.id = n.posted_by
       ORDER BY n.important DESC, n.created_at DESC`
    )
    .all();
  res.json({ notices });
});

// POST /api/notices  (admin only)
router.post('/', authenticate, requireRole('admin'), async (req, res) => {
  const { title, content, important } = req.body;
  if (!title || !content) {
    return res.status(400).json({ error: 'title and content are required' });
  }

  const isImportant = important ? 1 : 0;

  const info = db
    .prepare('INSERT INTO notices (title, content, important, posted_by) VALUES (?, ?, ?, ?)')
    .run(title, content, isImportant, req.user.id);

  // Notify all residents by email if the notice is marked important
  if (isImportant) {
    const residents = db.prepare("SELECT * FROM users WHERE role = 'resident'").all();
    await Promise.all(
      residents.map((r) =>
        sendEmail({
          to: r.email,
          subject: `Important Notice: ${title}`,
          text: `Hello ${r.name},\n\nA new important notice has been posted:\n\n"${title}"\n${content}\n\n- Society Maintenance Team`,
        })
      )
    );
  }

  const notice = db.prepare('SELECT * FROM notices WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ notice });
});

// DELETE /api/notices/:id (admin only)
router.delete('/:id', authenticate, requireRole('admin'), (req, res) => {
  const notice = db.prepare('SELECT * FROM notices WHERE id = ?').get(req.params.id);
  if (!notice) return res.status(404).json({ error: 'Notice not found' });
  db.prepare('DELETE FROM notices WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
