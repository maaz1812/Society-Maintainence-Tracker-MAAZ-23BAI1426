const db = require('../db/db');

/** Reads the configurable overdue threshold (in days) from settings table. */
function getOverdueThresholdDays() {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('overdue_threshold_days');
  return row ? Number(row.value) : 3;
}

function setOverdueThresholdDays(days) {
  db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(String(days), 'overdue_threshold_days');
}

/**
 * A complaint is overdue if it is not Resolved and its age (in days since
 * creation) exceeds the configurable threshold. Computed live so it always
 * reflects the current threshold and current time (no stale flags).
 */
function isOverdue(complaint, thresholdDays) {
  if (complaint.status === 'Resolved') return false;
  const created = new Date(complaint.created_at + 'Z'); // stored as UTC by sqlite datetime('now')
  const ageMs = Date.now() - created.getTime();
  const ageDays = ageMs / (1000 * 60 * 60 * 24);
  return ageDays > thresholdDays;
}

/** Attaches an `overdue: boolean` field to each complaint in the array. */
function annotateOverdue(complaints) {
  const threshold = getOverdueThresholdDays();
  return complaints.map((c) => ({ ...c, overdue: isOverdue(c, threshold) }));
}

module.exports = {
  getOverdueThresholdDays,
  setOverdueThresholdDays,
  isOverdue,
  annotateOverdue,
};
