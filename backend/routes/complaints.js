const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const db = require('../db/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { annotateOverdue } = require('../utils/overdue');
const { sendEmail } = require('../utils/email');

const router = express.Router();

// ---------- Photo upload config ----------
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext) ? ext : '';
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (req, file, cb) => {
    const allowed = /image\/(png|jpe?g|gif|webp)/.test(file.mimetype);
    cb(allowed ? null : new Error('Only image files are allowed'), allowed);
  },
});

function getHistory(complaintId) {
  return db
    .prepare('SELECT * FROM complaint_history WHERE complaint_id = ? ORDER BY timestamp ASC, id ASC')
    .all(complaintId);
}

function addHistory(complaintId, oldStatus, status, note, actor) {
  db.prepare(
    'INSERT INTO complaint_history (complaint_id, old_status, status, note, actor_id, actor_role, actor_name) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(complaintId, oldStatus || null, status, note || null, actor.id, actor.role, actor.name);
}

function getComplaintOr404(id, res) {
  const complaint = db.prepare('SELECT * FROM complaints WHERE id = ?').get(id);
  if (!complaint) {
    res.status(404).json({ error: 'Complaint not found' });
    return null;
  }
  return complaint;
}

// ---------- POST /api/complaints  (resident raises a complaint) ----------
router.post('/', authenticate, requireRole('resident'), upload.single('photo'), (req, res) => {
  const { category, description } = req.body;
  if (!category || !description) {
    return res.status(400).json({ error: 'category and description are required' });
  }

  const photo_path = req.file ? `/uploads/${req.file.filename}` : null;

  const info = db
    .prepare(
      'INSERT INTO complaints (resident_id, category, description, photo_path, priority, status) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(req.user.id, category, description, photo_path, 'Medium', 'Open');

  const complaintId = info.lastInsertRowid;
  addHistory(complaintId, null, 'Open', 'Complaint raised', req.user);

  const complaint = db.prepare('SELECT * FROM complaints WHERE id = ?').get(complaintId);
  res.status(201).json({ complaint, history: getHistory(complaintId) });
});

// ---------- GET /api/complaints/mine  (resident's own complaints + history) ----------
router.get('/mine', authenticate, requireRole('resident'), (req, res) => {
  const complaints = db
    .prepare('SELECT * FROM complaints WHERE resident_id = ? ORDER BY created_at DESC')
    .all(req.user.id);

  const annotated = annotateOverdue(complaints);
  const withHistory = annotated.map((c) => ({ ...c, history: getHistory(c.id) }));

  res.json({ complaints: withHistory });
});

// ---------- GET /api/complaints  (admin: view all, filter by category/status/date) ----------
router.get('/', authenticate, requireRole('admin'), (req, res) => {
  const { category, status, from, to } = req.query;

  let sql = `SELECT c.*, u.name as resident_name, u.email as resident_email, u.flat_no as resident_flat
             FROM complaints c JOIN users u ON u.id = c.resident_id WHERE 1=1`;
  const params = [];

  if (category) {
    sql += ' AND c.category = ?';
    params.push(category);
  }
  if (status) {
    sql += ' AND c.status = ?';
    params.push(status);
  }
  if (from) {
    sql += ' AND date(c.created_at) >= date(?)';
    params.push(from);
  }
  if (to) {
    sql += ' AND date(c.created_at) <= date(?)';
    params.push(to);
  }

  sql += ' ORDER BY c.created_at DESC';

  const complaints = db.prepare(sql).all(...params);
  const annotated = annotateOverdue(complaints);
  const withHistory = annotated.map((c) => ({ ...c, history: getHistory(c.id) }));

  // Overdue complaints surface at the top of the admin view
  withHistory.sort((a, b) => {
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    return new Date(b.created_at) - new Date(a.created_at);
  });

  res.json({ complaints: withHistory });
});

// ---------- GET /api/complaints/:id  (detail + history; owner resident or admin) ----------
router.get('/:id', authenticate, (req, res) => {
  const complaint = getComplaintOr404(req.params.id, res);
  if (!complaint) return;

  if (req.user.role === 'resident' && complaint.resident_id !== req.user.id) {
    return res.status(403).json({ error: 'You may only view your own complaints' });
  }

  const [withOverdue] = annotateOverdue([complaint]);
  res.json({ complaint: withOverdue, history: getHistory(complaint.id) });
});

// ---------- PATCH /api/complaints/:id/status  (admin updates status) ----------
router.patch('/:id/status', authenticate, requireRole('admin'), async (req, res) => {
  const { status, note } = req.body;
  const validStatuses = ['Open', 'In Progress', 'Resolved'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: `status must be one of ${validStatuses.join(', ')}` });
  }

  const complaint = getComplaintOr404(req.params.id, res);
  if (!complaint) return;

  if (complaint.status === 'Resolved') {
    return res.status(400).json({ error: 'This complaint is already Resolved and closed' });
  }

  const resolvedAt = status === 'Resolved' ? new Date().toISOString() : complaint.resolved_at;

  db.prepare(
    "UPDATE complaints SET status = ?, updated_at = datetime('now'), resolved_at = ? WHERE id = ?"
  ).run(status, resolvedAt, complaint.id);

  addHistory(complaint.id, complaint.status, status, note, req.user);

  // Notify resident by email
  const resident = db.prepare('SELECT * FROM users WHERE id = ?').get(complaint.resident_id);
  if (resident) {
    await sendEmail({
      to: resident.email,
      subject: `Complaint #${complaint.id} status updated: ${status}`,
      text: `Hello ${resident.name},\n\nYour complaint "${complaint.category}: ${complaint.description}" is now marked as "${status}".${
        note ? `\nNote from admin: ${note}` : ''
      }\n\n- Society Maintenance Team`,
    });
  }

  const updated = db.prepare('SELECT * FROM complaints WHERE id = ?').get(complaint.id);
  res.json({ complaint: updated, history: getHistory(complaint.id) });
});

// ---------- PATCH /api/complaints/:id/priority  (admin sets priority) ----------
router.patch('/:id/priority', authenticate, requireRole('admin'), (req, res) => {
  const { priority } = req.body;
  const validPriorities = ['Low', 'Medium', 'High'];
  if (!validPriorities.includes(priority)) {
    return res.status(400).json({ error: `priority must be one of ${validPriorities.join(', ')}` });
  }

  const complaint = getComplaintOr404(req.params.id, res);
  if (!complaint) return;

  db.prepare("UPDATE complaints SET priority = ?, updated_at = datetime('now') WHERE id = ?").run(
    priority,
    complaint.id
  );

  addHistory(complaint.id, complaint.status, complaint.status, `Priority set to ${priority}`, req.user);

  const updated = db.prepare('SELECT * FROM complaints WHERE id = ?').get(complaint.id);
  res.json({ complaint: updated, history: getHistory(complaint.id) });
});

module.exports = router;
