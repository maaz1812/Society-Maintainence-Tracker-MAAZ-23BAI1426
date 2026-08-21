const express = require('express');
const db = require('../db/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { annotateOverdue, getOverdueThresholdDays } = require('../utils/overdue');

const router = express.Router();

// GET /api/dashboard  (admin only) - totals by status, by category, overdue count
router.get('/', authenticate, requireRole('admin'), (req, res) => {
  const byStatusRows = db
    .prepare('SELECT status, COUNT(*) as count FROM complaints GROUP BY status')
    .all();

  const byCategoryRows = db
    .prepare('SELECT category, COUNT(*) as count FROM complaints GROUP BY category')
    .all();

  const totalComplaints = db.prepare('SELECT COUNT(*) as count FROM complaints').get().count;

  const allComplaints = db.prepare('SELECT * FROM complaints').all();
  const overdueCount = annotateOverdue(allComplaints).filter((c) => c.overdue).length;

  const byStatus = { Open: 0, 'In Progress': 0, Resolved: 0 };
  byStatusRows.forEach((r) => (byStatus[r.status] = r.count));

  const byCategory = {};
  byCategoryRows.forEach((r) => (byCategory[r.category] = r.count));

  res.json({
    total_complaints: totalComplaints,
    by_status: byStatus,
    by_category: byCategory,
    overdue_count: overdueCount,
    overdue_threshold_days: getOverdueThresholdDays(),
  });
});

module.exports = router;
