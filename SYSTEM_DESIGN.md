# System Design Write-up

## a. Complaint History Model

`complaint_history` is an append-only log: `(id, complaint_id, old_status, status, note, actor_id,
actor_role, actor_name, timestamp)`. Every transition — including the initial "Open" on creation,
where `old_status` is null — is inserted as a new row; existing rows are never updated or deleted.
`complaints.status` stores the *current* state redundantly, so "what's the status right now" is a
single indexed row read instead of a `MAX(timestamp)` scan over history on every list view — a
standard read-optimization trade-off, since status is read far more often than it changes.
`old_status` on each row makes every transition self-describing (e.g. "Open → In Progress") without
needing to look at the previous row, which matters once history is used for more than display —
e.g. computing time-in-status for SLA analytics, or per-admin resolution-speed reporting, both of
which are direct row-scans over this table with no schema change needed. Priority changes are
logged into the same table (status carried through unchanged) so a reviewer sees one merged
timeline rather than stitching two tables together. `Resolved` is enforced as terminal at the API
layer: the status-update endpoint rejects further transitions once a complaint is Resolved, so
"closed" isn't just a UI convention.

## b. Overdue Detection

The rule: a complaint is overdue if `status != 'Resolved'` and `(now - created_at) >
overdue_threshold_days`. The threshold is a single row in a `settings` table (seeded on first run
from `OVERDUE_THRESHOLD_DAYS` in `.env`, default 3), editable live by an admin via
`PUT /api/settings/overdue-threshold` — never hardcoded in application logic.

**Chosen approach: computed at query time**, not a scheduled job flipping a stored boolean. Every
read of the admin complaint list and the dashboard re-evaluates each non-Resolved complaint's age
against the *current* threshold. Trade-off: read-time costs a cheap per-row date comparison on each
request, versus a job-based flag that reads marginally faster but goes stale between runs and adds
a second moving part that must run reliably. At society-scale complaint volumes (tens to low
hundreds open at once), that cost is negligible and always-correct beats the reads-per-second a
cached flag would buy. An index on `complaints(status, created_at)` keeps the comparison cheap as
history grows. The admin list defaults to overdue-first sorting, so surfacing overdue items doesn't
depend on a filter being applied, and the dashboard's `overdue_count` and the list's per-row
`overdue` flag both run through the same `annotateOverdue()` function — the two views can never
disagree about what counts as overdue.

## c. Photo Handling

Upload is `multipart/form-data`: client → Multer (disk storage) → local filesystem at
`backend/uploads/`. Files are validated by MIME type (PNG/JPEG/GIF/WebP only) and capped at 5MB;
filenames are randomized (`<timestamp>-<random>.<ext>`) rather than trusting the original name, to
avoid collisions and path-based attacks. **Storage choice:** local disk, not S3/Cloudinary — this
is a single-service deployment (one Node process serves the API, the frontend, and the uploaded
files via a static route), so adding an external object-store dependency would be pure overhead for
the assignment's scale; the trade-off is that ephemeral-filesystem hosts (e.g. a free tier with no
attached disk) lose photos on redeploy, which the README flags explicitly with the fix (mount a
persistent disk, or swap the storage adapter for S3 later — the upload code only touches one
function, so that swap doesn't ripple through the rest of the app). Only the relative path
(`/uploads/<file>`) is stored on the complaint row and rendered directly as an `<img src>`. A photo
is optional per the spec; omitting it just leaves `photo_path` null. Scaling to multiple photos per
complaint is a matter of moving `photo_path` into a child table (`complaint_photos`) keyed by
`complaint_id` — the upload and validation logic underneath doesn't change.

## d. Notification Flow

Two triggers: an admin status change on a complaint, and a notice posted with `important: true`.
Both call one `sendEmail()` helper wrapping **Nodemailer**, chosen because it works with any
free-tier SMTP provider (Gmail App Password, Mailtrap, Ethereal) via plain environment variables —
no vendor SDK or paid API lock-in. Emails are sent **synchronously within the triggering request**
(not queued): status-change volume is one email per admin action, and notice volume is one
fan-out per notice post, both low enough that added latency is imperceptible and a message queue
would be unjustified complexity for this scale. **Failure handling:** `sendEmail()` catches its own
errors, logs them, and returns a `{ simulated: true, error }` result instead of throwing — so a
down or misconfigured SMTP server never fails or blocks the underlying status-update / notice-post
request; the complaint/notice write always succeeds even if the email doesn't. When SMTP isn't
configured at all (no `.env` values), the same function logs the would-be email to the console
instead of attempting delivery, so the full notification *logic* is exercised and demoable without
requiring real mail credentials.
