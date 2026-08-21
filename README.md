# Society Maintenance Tracker

**Live Demo / Website:** [https://society-maintainence-tracker-maaz.onrender.com](https://society-maintainence-tracker-maaz.onrender.com)

A full-stack platform for apartment societies to manage maintenance complaints: residents raise
and track complaints with photos, admins triage them through a status/priority workflow, and
everyone stays informed through a pinned notice board and email alerts.

**Stack:** Node.js + Express (API) · Node's built-in `node:sqlite` (database, zero extra DB
dependency) · Plain HTML/CSS/JS frontend (no build step, no framework) · JWT auth · Multer (photo
uploads) · Nodemailer (email).

---

## ⚡ Quick Start (zero configuration required)

```bash
cd backend
npm install
npm start
```

That's it — **no `.env` file is required.** Open `http://localhost:5000`, and on the login page
click **"Demo Admin"** or **"Demo Resident"** for one-click access to a pre-populated demo account
(sample complaints in every status, each with a photo, plus a pinned important notice). No
registration needed.

If you'd rather sign in manually, the seeded demo credentials are:

| Role | Email | Password |
|---|---|---|
| Admin | `admin@demo.com` | `Admin@123` |
| Resident | `resident@demo.com` | `Resident@123` |

These accounts, plus a handful of sample complaints and notices, are created automatically the
first time the server starts against an empty database (see `backend/db/seed.js`) — so the app is
never blank and never requires setup before it can be evaluated.

To register your **own** additional admin account instead of using the seeded one, use signup code
`ADMIN2026` on the register page (this is a fixed built-in default — see section 4 to change it).

---


## 1. Project structure

```
society-maintenance-tracker/
├── backend/
│   ├── config.js               # single source of truth for JWT_SECRET / ADMIN_SIGNUP_CODE with safe defaults
│   ├── db/db.js                # DB connection + schema (auto-created on first run)
│   ├── db/seed.js              # auto-seeds demo admin/resident + sample data on first run
│   ├── seed-assets/            # 4 illustrative demo photos, copied into uploads/ at seed time
│   ├── middleware/auth.js     # JWT auth + role-guard middleware
│   ├── routes/                # auth, complaints, notices, dashboard, settings
│   ├── utils/                 # email.js, overdue.js
│   ├── uploads/                # complaint photos (created at runtime)
│   ├── server.js              # Express entry point (also serves the frontend)
│   ├── package.json
│   └── .env.example
├── frontend/
│   ├── index.html             # redirects to login or the right dashboard
│   ├── login.html / register.html
│   ├── resident.html          # raise complaints, view history, notice board
│   ├── admin.html             # dashboard, complaints table, notices, settings
│   ├── css/style.css
│   └── js/api.js              # shared fetch/auth helper
├── README.md
└── SYSTEM_DESIGN.md
```

The backend serves the frontend as static files, so the whole app runs from **one process on one
port** — convenient for both local dev and single-service hosting (Render/Railway/Vercel).

---

## 2. Requirements

- **Node.js 22.5+** (the app uses Node's built-in `node:sqlite` module, available from Node 22.5
  onward — no native compilation, no separate database server to install).
- npm (bundled with Node).

Check your version: `node --version`

---

## 3. Setup & run locally

```bash
cd backend
npm install
npm start
```

No `.env` file is required — see the Quick Start above. If you want to override the built-in
defaults (a real deployment, custom secrets, real email), copy `.env.example` to `.env` and edit
it; see section 4 for what each variable does.

The server starts on `http://localhost:5000` (or whatever `PORT` you set) and serves both the API
(`/api/...`) and the frontend (`/`, `/login.html`, etc.) from that same URL. Open it in a browser.

On first run, the SQLite database file is created automatically at `backend/data/society.db` with
all tables, and seeded with the demo admin/resident accounts and sample data described in the
Quick Start section — no manual migration or setup step required.

### Creating additional accounts

- Any number of **resident** accounts can be created freely from `/register.html`.
- To register an additional **admin** account, toggle "Admin" on the register page and enter the
  admin signup code — `ADMIN2026` by default, or whatever you set `ADMIN_SIGNUP_CODE` to in `.env`.
  This prevents random residents from self-promoting to admin.

### Configuring email (optional)

Leave the `SMTP_*` variables unset and the app still works fully — status-change and
important-notice emails are simply logged to the server console instead of sent, so you can demo
and grade the whole flow without any mail account. To send real emails, create a `.env` (from
`.env.example`) and fill in any SMTP provider's details (Gmail App Password, Mailtrap, Ethereal,
etc.).

---

## 4. Environment variables (`.env.example`) — all optional

```
PORT=5000
JWT_SECRET=replace_with_a_long_random_string
ADMIN_SIGNUP_CODE=replace_with_a_secret_code

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_app_password
SMTP_FROM=your_email@gmail.com
```

None of these are required to run the app — every one has a safe built-in fallback defined in
`backend/config.js` (for `JWT_SECRET`/`ADMIN_SIGNUP_CODE`) or is simply optional (email). Create a
`.env` only to override a default for a real deployment.

| Variable             | Required | Purpose                                                        |
|-----------------------|----------|------------------------------------------------------------------|
| `PORT`                | No (default 5000) | Port the Express server listens on                    |
| `JWT_SECRET`          | No (fixed built-in default) | Signing secret for auth tokens. Set your own for production so token security doesn't depend on a publicly-known default. |
| `ADMIN_SIGNUP_CODE`   | No (default `ADMIN2026`) | Shared code required to self-register as an admin. Change it if you don't want the public default to grant admin access. |
| `SMTP_HOST/PORT/USER/PASS/FROM` | No | SMTP credentials for real email delivery; omit to log emails to console instead |

---

## 5. Database schema

SQLite, 5 tables, created automatically by `backend/db/db.js`:

```sql
users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT CHECK (role IN ('resident','admin')) DEFAULT 'resident',
  flat_no TEXT,
  created_at TEXT DEFAULT (datetime('now'))
)

complaints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resident_id INTEGER NOT NULL REFERENCES users(id),
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  photo_path TEXT,
  priority TEXT CHECK (priority IN ('Low','Medium','High')) DEFAULT 'Medium',
  status TEXT CHECK (status IN ('Open','In Progress','Resolved')) DEFAULT 'Open',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  resolved_at TEXT
)

complaint_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id INTEGER NOT NULL REFERENCES complaints(id),
  old_status TEXT,              -- null only for the very first row (creation)
  status TEXT NOT NULL,
  note TEXT,
  actor_id INTEGER REFERENCES users(id),
  actor_role TEXT,
  actor_name TEXT,
  timestamp TEXT DEFAULT (datetime('now'))
)

notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  important INTEGER DEFAULT 0,
  posted_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now'))
)

settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
)  -- currently stores: overdue_threshold_days

-- Indexes
CREATE INDEX idx_complaints_status_created ON complaints (status, created_at);
CREATE INDEX idx_history_complaint ON complaint_history (complaint_id, timestamp);
```

**Why `complaint_history` is a separate append-only table, not just a `status` column with
`updated_at`:** a single mutable status column can only ever tell you the *current* state — the
moment an admin changes it, whatever came before is gone. `complaint_history` instead stores one
immutable row per transition (`old_status → status`, who did it, when, and an optional note), so
nothing is ever overwritten or deleted. `complaints.status` still exists and is kept in sync on
every write, purely as a read-optimization — it's what the frequent "list complaints" and dashboard
queries hit, so they don't need to compute the latest history row on every request. The full
timeline only gets read when someone actually opens a complaint's history. This is also what makes
future reporting (e.g. average time-to-resolve, per-admin performance) possible without a schema
change — it's a row-scan over data that's already there. `idx_complaints_status_created` supports
both the overdue-detection query pattern (filter non-Resolved, compare `created_at`) and the
default admin sort.

---

## 6. API documentation

Base URL: `/api`. All endpoints except register/login require header `Authorization: Bearer <token>`.

### Auth

| Method | Endpoint | Role | Body | Description |
|---|---|---|---|---|
| POST | `/auth/register` | — | `{ name, email, password, flat_no?, role?, admin_code? }` | Register a resident (default) or admin (needs `admin_code`) |
| POST | `/auth/login` | — | `{ email, password }` | Returns `{ token, user }` |
| GET | `/auth/me` | any | — | Returns the current authenticated user |

### Complaints

| Method | Endpoint | Role | Body | Description |
|---|---|---|---|---|
| POST | `/complaints` | resident | multipart: `category, description, photo?` | Raise a complaint; creates the first history entry ("Open") |
| GET | `/complaints/mine` | resident | — | All of the caller's complaints, each with `overdue` flag and full `history` |
| GET | `/complaints` | admin | query: `category?, status?, from?, to?` | All complaints (with resident info), filterable; overdue items sorted first |
| GET | `/complaints/:id` | resident (own) / admin | — | Single complaint + full history |
| PATCH | `/complaints/:id/status` | admin | `{ status, note? }` | Updates status, appends history, emails the resident. Fails with 400 if already `Resolved` |
| PATCH | `/complaints/:id/priority` | admin | `{ priority }` | Sets `Low/Medium/High`, appends a history entry |

### Notices

| Method | Endpoint | Role | Body | Description |
|---|---|---|---|---|
| GET | `/notices` | any | — | All notices, important ones first (pinned) |
| POST | `/notices` | admin | `{ title, content, important? }` | Creates a notice; if `important`, emails every resident |
| DELETE | `/notices/:id` | admin | — | Deletes a notice |

### Dashboard

| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/dashboard` | admin | `{ total_complaints, by_status, by_category, overdue_count, overdue_threshold_days }` |

### Settings

| Method | Endpoint | Role | Body | Description |
|---|---|---|---|---|
| GET | `/settings/overdue-threshold` | any authenticated user | — | Current threshold in days (readable by residents too, so their "days open" indicators stay consistent with the admin view) |
| PUT | `/settings/overdue-threshold` | admin | `{ days }` | Reconfigures the overdue threshold |

### Misc

- `GET /api/health` — liveness check, no auth.
- `GET /uploads/<filename>` — serves uploaded complaint photos (static).

All error responses are `{ "error": "message" }` with an appropriate HTTP status (400/401/403/404).

---

## 7. Deploying (Render / Railway / similar)

1. Push this repo to GitHub (branch `main`).
2. Create a new **Web Service** on Render (or Railway) pointing at the `backend/` folder as the
   root (Build command: `npm install`, Start command: `npm start`).
3. Set the environment variables from section 4 in the host's dashboard (`JWT_SECRET`,
   `ADMIN_SIGNUP_CODE`, and optionally the `SMTP_*` values).
4. **Persistent disk note:** SQLite writes to `backend/data/society.db` and uploaded photos go to
   `backend/uploads/`. On platforms with ephemeral filesystems (e.g. Render's free tier without a
   disk), these reset on redeploy — attach a small persistent disk mounted at `backend/data` and
   `backend/uploads` if you need data to survive deploys.
5. Deploy. The single service serves both the API and the frontend, so no separate frontend
   deployment or CORS configuration is needed.

---

## 8. How to verify each deliverable

See the companion checklist at the end of the submission message for a step-by-step walkthrough
of every feature (registration, complaint lifecycle, history, overdue flagging, notices, dashboard,
emails) using the running app.
