# TaskFlow – Multi-Tenant Task Management

TaskFlow is a task management platform for teams. Each organization ("workspace") is strictly isolated: people only ever see the data of the workspaces they belong to. One account can belong to several workspaces and switch between them.

![TaskFlow Dashboard](https://raw.githubusercontent.com/Amruthavarshini19/Multi-Tenant-Task-Management-System/main/frontend/src/assets/hero.png)

## Features

- **Workspaces** – create several, switch from the sidebar, rename, leave or delete (with type-the-name confirmation).
- **Real email addresses only** – sign-up and invitations check the address format, block fake and throwaway domains, look up the domain's mail servers, and require clicking an emailed link.
- **Invitations** – admins invite by email; the person accepts and chooses their own password (or joins with their existing account). Pending invites can be resent or cancelled.
- **Roles** – admins manage everything; members see and update only the tasks assigned to them. The last admin of a workspace is protected.
- **Kanban board** – drag-and-drop between columns, priorities, labels, due dates (overdue highlighting), comments, search and filters.
- **Notifications** – emails when a task is assigned to you and the day before it's due (can be turned off in Settings).
- **Audit trail** – who did what and when, with filters, paging, expandable change details and CSV export.
- **Plans and billing** – Free and Pro plans with Razorpay subscriptions (see [Billing](#billing)).
- **Security** – short-lived access tokens kept in memory, rotating refresh tokens in an httpOnly cookie, instant logout, rate limits and account lockout, CSRF-protected Google sign-in.

## Tech stack

| Layer | Technology |
| :--- | :--- |
| Frontend | React 19, React Router 7, Tailwind CSS 4, Lucide icons, Vite |
| Backend | Node.js 22, Express 4, `pg` (plain SQL with versioned migrations) |
| Data | PostgreSQL 16, Redis 7 (sessions, rate limits, job locks) |
| Email | SendGrid (or Gmail SMTP) |
| Payments | Razorpay subscriptions |
| Infrastructure | Docker Compose, nginx, GitHub Actions CI |

## Run it locally

### Option 1: Docker (easiest, Windows/macOS/Linux)

Needs [Docker Desktop](https://www.docker.com/products/docker-desktop/).

1. Copy `.env.example` to `.env` and fill it in (see [Configuration](#configuration)). For local use you can set `MAIL_PROVIDER=log` to print emails to the backend log instead of sending them.
2. On Windows double-click **`start-local.bat`**, or run:
   ```bash
   docker compose -f docker-compose.local.yml up -d --build
   ```
3. Open **http://localhost:8080**. Stop it with `stop-local.bat` or `docker compose -f docker-compose.local.yml down`.

> `docker-compose.yml` is the **production** setup (HTTPS with Let's Encrypt). Use `docker-compose.local.yml` on your own computer.

### Option 2: Node directly (for development)

Needs Node.js 22+, PostgreSQL 16 and Redis 7 running locally.

```bash
# Backend (http://localhost:4000)
cd backend
npm ci
# set DATABASE_URL, REDIS_URL, JWT_SECRET, FRONTEND_URL=http://localhost:5173,
# COOKIE_SECURE=false and MAIL_PROVIDER=log in your shell or .env
npm run dev

# Frontend (http://localhost:5173), in another terminal
cd frontend
npm ci
npm run dev
```

The frontend dev server forwards `/api` to `http://localhost:4000` (override with `VITE_API_PROXY`).

## Configuration

All settings live in `.env` (never commit it). `.env.example` lists every option.

| Variable | Required | What it does |
| :--- | :--- | :--- |
| `DATABASE_URL` | yes | Postgres connection string |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Docker | Used by the Postgres and backup containers |
| `REDIS_URL` | yes | Redis connection string |
| `JWT_SECRET` | yes | Long random value. Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. The server refuses to start in production with a placeholder. |
| `FRONTEND_URL` | yes | Public URL of the site, used in email links (e.g. `https://amrut-tasks.duckdns.org`) |
| `ALLOWED_ORIGIN` | yes | Same as `FRONTEND_URL` (comma-separate several) |
| `NODE_ENV` | yes | `production` on the server |
| `COOKIE_SECURE` | no | Defaults to `true` in production. Set `false` only for plain-http local testing. |
| `TRUST_PROXY_HOPS` | no | Number of proxies in front of the backend (nginx = `1`, the default) |
| `MAIL_PROVIDER` | yes | `sendgrid`, `gmail` or `log` (log = print only, local testing) |
| `MAIL_FROM`, `MAIL_FROM_NAME` | SendGrid | Sender address (must be verified in SendGrid) and display name |
| `SENDGRID_API_KEY` | SendGrid | API key with "Mail Send" permission |
| `MAIL_USER`, `MAIL_PASS` | Gmail | Gmail address and an [App Password](https://support.google.com/accounts/answer/185833) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | no | Google sign-in. Leave the placeholders to hide it. Callback: `https://<your-domain>/api/auth/google/callback` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PRO_PLAN_ID` | billing | See [Billing](#billing) |
| `SENTRY_DSN` | no | Backend error monitoring (see [Monitoring](#monitoring)) |

### Setting up SendGrid

1. Create a [SendGrid](https://sendgrid.com) account.
2. **Settings → Sender Authentication**: authenticate your domain (best deliverability) or at least verify a single sender address.
3. **Settings → API Keys → Create API Key** with *Restricted Access → Mail Send: Full Access*.
4. In `.env`: `MAIL_PROVIDER=sendgrid`, `SENDGRID_API_KEY=<key>`, `MAIL_FROM=<the verified address>`.

Click tracking is turned off for TaskFlow's emails so verification and invitation links aren't rewritten.

## Tests and CI

The backend has an API test suite (Node's built-in test runner + supertest) that runs against a real Postgres and Redis:

```bash
cd backend
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/taskmanager_test \
REDIS_URL=redis://localhost:6379/1 \
npm test
```

Use a separate, throwaway database: the tests empty it first.

GitHub Actions (`.github/workflows/ci.yml`) runs on every push and pull request:
- backend tests against Postgres 16 and Redis 7,
- frontend lint and production build,
- `npm audit` for known vulnerabilities in production dependencies,
- Docker image builds.

Dependabot (`.github/dependabot.yml`) opens weekly pull requests to keep dependencies current; CI checks each one.

## Database migrations

Schema changes live in `backend/src/db/migrations/` as numbered SQL files (`001_baseline.sql`, `002_teams.sql`, …). On start-up the backend applies any that haven't run yet, in order, each in its own transaction, and records them in `schema_migrations`. To change the schema, add a new file with the next number; never edit one that has already been deployed.

## Deploying to production

On the server (with Docker and the Let's Encrypt certificates already in place):

```bash
git pull
docker compose up -d --build
```

Before the first deploy of this version, check `.env` on the server:

- [ ] `JWT_SECRET` is a new random value (not the old placeholder). Changing it signs everyone out once.
- [ ] `NODE_ENV=production`, `FRONTEND_URL` and `ALLOWED_ORIGIN` are your `https://` domain.
- [ ] Email is configured (`MAIL_PROVIDER=sendgrid` + key + verified `MAIL_FROM`).
- [ ] Razorpay keys, plan ID and webhook secret are set if billing is enabled.
- [ ] Optional: `SENTRY_DSN`.

`docker compose ps` should show every service as healthy. The backend's readiness check is `GET /health/ready` (checks Postgres and Redis).

## Backups

The production compose file includes a `backup` service that saves a compressed Postgres dump to `./backups/` every 24 hours and deletes dumps older than 14 days (change `BACKUP_INTERVAL_HOURS` / `BACKUP_KEEP_DAYS` in `docker-compose.yml`).

- Copy `./backups/` off the server regularly (e.g. to cloud storage). A backup on the same disk doesn't survive losing that disk.
- To restore (replaces the current database):
  ```bash
  ./scripts/restore.sh backups/taskmanager-YYYYMMDD-HHMMSS.dump
  ```
- Test a restore every now and then.

## Monitoring

- **Logs**: in production the backend writes one JSON line per request (request ID, user, workspace, status, duration). `docker compose logs -f backend` to follow them. Server errors return a `requestId` that matches the log line.
- **Errors**: set `SENTRY_DSN` (backend) to send unexpected errors to [Sentry](https://sentry.io). For the frontend, build with `VITE_SENTRY_DSN` (Docker build arg). Cookies and auth headers are never sent.
- **Health**: `GET /health` (process up) and `GET /health/ready` (database and Redis reachable).

## Billing

| Plan | Price | Limits |
| :--- | :--- | :--- |
| Free | ₹0 | 5 members (pending invitations count), 100 tasks |
| Pro | ₹799 / month per workspace | Unlimited members and tasks |

Limits live in `backend/src/modules/billing/plans.js`. Workspaces that drop back to Free keep all their data; they just can't add more members or tasks while over the limit.

### How it works

1. A workspace admin clicks **Upgrade to Pro** on the *Plan & Billing* page. The backend creates a Razorpay subscription and the browser opens Razorpay Checkout.
2. After payment, the backend verifies Razorpay's signature (using the subscription ID stored on the server) and switches the workspace to Pro.
3. Razorpay then sends webhooks for every renewal, failed payment, halt or cancellation. Each is signature-checked, stored once in `billing_events` (retries are ignored), and the workspace plan is updated from the latest subscription state.
4. **Cancel** keeps Pro until the end of the paid month, then the workspace moves to Free. Deleting a workspace cancels its subscription immediately.

### Setting up Razorpay

1. In the [Razorpay Dashboard](https://dashboard.razorpay.com), switch to **Test mode** first.
2. **Subscriptions → Plans → Create plan**: ₹799, billing every 1 month. Copy the plan ID (`plan_…`) into `RAZORPAY_PRO_PLAN_ID`.
3. **Account & Settings → API Keys**: generate a key; put the key ID and secret in `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`.
4. **Account & Settings → Webhooks → Add new webhook**:
   - URL: `https://<your-domain>/api/billing/webhook`
   - Secret: any long random string; put the same value in `RAZORPAY_WEBHOOK_SECRET`
   - Events: all `subscription.*` events (at least activated, charged, pending, halted, cancelled, completed, paused, resumed).
5. Restart the backend and upgrade a test workspace using Razorpay's [test cards](https://razorpay.com/docs/payments/payments/test-card-details/).
6. When everything works, repeat steps 2–4 in **Live mode** (live keys, live plan, live webhook) and update `.env`.

Before Razorpay activates live payments it reviews your site. Fill in your business details in `frontend/src/config/site.js` (they appear on the Terms, Privacy, Cancellation & Refunds and Contact pages and are linked from the sign-in page and billing page), and have the policies reviewed for your business.

## Project structure

```
backend/
  src/
    app.js              Express app (routes, middleware)
    server.js           Start-up: config check, migrations, background jobs
    db/migrations/      Numbered SQL migrations
    modules/            auth, users, invites, organizations, tasks, audit, billing
    middlewares/        auth, roles, rate limits, errors
    jobs/               Due-date reminder emails
    utils/              Email, notifications, monitoring
  test/                 API tests
frontend/
  src/
    pages/              One file per screen
    components/         Board, task drawer, modals, sidebar, workspace switcher
    contexts/           Auth (session) and theme
    lib/                HTTP client (token refresh), monitoring
nginx/                  Production reverse proxy (HTTPS)
scripts/                Backup and restore
```

---

Built with ❤️ by [Amruthavarshini19](https://github.com/Amruthavarshini19)
