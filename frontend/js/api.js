// api.js - shared fetch wrapper and auth/session helpers
const API_BASE = '/api';

function getToken() {
  return localStorage.getItem('smt_token');
}
function getUser() {
  const raw = localStorage.getItem('smt_user');
  return raw ? JSON.parse(raw) : null;
}
function setSession(token, user) {
  localStorage.setItem('smt_token', token);
  localStorage.setItem('smt_user', JSON.stringify(user));
}
function clearSession() {
  localStorage.removeItem('smt_token');
  localStorage.removeItem('smt_user');
}
function logout() {
  clearSession();
  window.location.href = '/login.html';
}

/**
 * requireAuth: guards a page so only logged-in users of the right role can view it.
 * role: 'resident' | 'admin' | null (null = any authenticated user)
 */
function requireAuth(role) {
  const user = getUser();
  const token = getToken();
  if (!token || !user) {
    window.location.href = '/login.html';
    return null;
  }
  if (role && user.role !== role) {
    window.location.href = user.role === 'admin' ? '/admin.html' : '/resident.html';
    return null;
  }
  return user;
}

/**
 * apiFetch: wraps fetch with auth header + JSON handling.
 * If `formData` is passed, sends multipart/form-data (no JSON header, no stringify).
 */
async function apiFetch(path, { method = 'GET', body = null, formData = null } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const options = { method, headers };

  if (formData) {
    options.body = formData; // browser sets multipart boundary automatically
  } else if (body) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  const res = await fetch(`${API_BASE}${path}`, options);
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    data = null;
  }

  if (res.status === 401 && token) {
    // We DID send a token and the server rejected it (missing/invalid/expired,
    // e.g. after a server restart with a different secret). Don't leave the
    // user stuck re-submitting forever - clear the dead session and send them
    // to log in again, which issues a fresh valid token.
    //
    // Important: this branch only fires when `token` was actually attached to
    // this request. A 401 from /auth/login or /auth/register (wrong password,
    // bad admin code, etc.) never sends a token, so those fall through to the
    // normal error handling below and show their real server message instead
    // of being misreported as "session expired".
    clearSession();
    const isAuthPage = window.location.pathname === '/login.html' || window.location.pathname === '/register.html';
    if (!isAuthPage) {
      window.location.href = '/login.html?reason=session_expired';
    }
    throw new Error('Your session has expired. Please sign in again.');
  }

  if (!res.ok) {
    const message = (data && data.error) || `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data;
}

function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso.endsWith('Z') || iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  return d.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

const CATEGORY_ICONS = {
  Plumbing: '🚿',
  Electrical: '⚡',
  Elevator: '🛗',
  Housekeeping: '🧹',
  Security: '🛡️',
  Parking: '🚗',
  'Common Area': '🏛️',
  'Pest Control': '🐜',
  Other: '📋',
};
function categoryIcon(category) {
  return CATEGORY_ICONS[category] || '📋';
}

/** Renders a small "days open" badge, escalating color as it approaches/exceeds the overdue threshold. */
function daysOpenBadge(createdAt, resolvedAt, thresholdDays) {
  if (resolvedAt) return '';
  const created = new Date(createdAt.includes('T') ? createdAt : createdAt.replace(' ', 'T') + 'Z');
  const days = Math.floor((Date.now() - created.getTime()) / (1000 * 60 * 60 * 24));
  let cls = '';
  if (thresholdDays != null) {
    if (days > thresholdDays) cls = 'danger';
    else if (days >= thresholdDays * 0.7) cls = 'warn';
  }
  const label = days === 0 ? 'Raised today' : days === 1 ? '1 day open' : `${days} days open`;
  return `<span class="days-open-badge ${cls}">${label}</span>`;
}

function historyDotClass(status) {
  if (status === 'Open') return 'dot-open';
  if (status === 'In Progress') return 'dot-progress';
  if (status === 'Resolved') return 'dot-resolved';
  return '';
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
