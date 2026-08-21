const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const { getOverdueThresholdDays, setOverdueThresholdDays } = require('../utils/overdue');

const router = express.Router();

// GET /api/settings/overdue-threshold  (any authenticated user — read-only transparency
// so residents' "days open" indicators can be colored consistently with admin's view)
router.get('/overdue-threshold', authenticate, (req, res) => {
  res.json({ overdue_threshold_days: getOverdueThresholdDays() });
});

// PUT /api/settings/overdue-threshold  (admin only) - reconfigure threshold days
router.put('/overdue-threshold', authenticate, requireRole('admin'), (req, res) => {
  const { days } = req.body;
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) {
    return res.status(400).json({ error: 'days must be a positive number' });
  }
  setOverdueThresholdDays(n);
  res.json({ overdue_threshold_days: n });
});

module.exports = router;
