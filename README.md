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

> Docker is for running TaskFlow on your own computer. Production runs on Render, Vercel and Neon (see [Deploying](#deploying-to-production)).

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
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Docker | Used by the local Postgres container |
| `REDIS_URL` | yes | Redis connection string |
| `JWT_SECRET` | yes | Long random value. Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. The server refuses to start in production with a placeholder. |
| `FRONTEND_URL` | yes | Public URL of the site, used in email links (e.g. `https://taskflow-xyz.vercel.app`) |
| `ALLOWED_ORIGIN` | no | Extra origins allowed to call the API directly (comma-separated) |
| `NODE_ENV` | yes | `production` on the server |
| `COOKIE_SECURE` | no | Defaults to `true` in production. Set `false` only for plain-http local testing. |
| `TRUST_PROXY_HOPS` | no | Number of proxies in front of the backend (local nginx = `1`, the default; Vercel → Render = `4`). Set `LOG_FORWARDED_CHAIN=on` to log the `X-Forwarded-For` chain and count them. |
| `MAIL_PROVIDER` | yes | `brevo`, `sendgrid`, `gmail` or `log` (log = print only, local testing) |
| `BREVO_API_KEY` | Brevo | Brevo API key (SMTP & API → API Keys) |
| `MAIL_FROM`, `MAIL_FROM_NAME` | Brevo/SendGrid | Sender address (verified with the provider) and display name |
| `SENDGRID_API_KEY` | SendGrid | API key with "Mail Send" permission |
| `MAIL_USER`, `MAIL_PASS` | Gmail | Gmail address and an [App Password](https://support.google.com/accounts/answer/185833). Needs outgoing SMTP ports, which Render's free plan blocks. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | no | Google sign-in. Leave the placeholders to hide it. Callback: `https://<your-domain>/api/auth/google/callback` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PRO_PLAN_ID` | billing | See [Billing](#billing) |
| `FREE_STORAGE_MB`, `PRO_STORAGE_MB` | no | File storage per workspace (defaults 50 and 500). Files are stored in Postgres, so keep these within the database's size. |
| `SENTRY_DSN` | no | Backend error monitoring (see [Monitoring](#monitoring)) |

### Setting up email (Brevo)

1. Create a free [Brevo](https://www.brevo.com) account (300 emails a day).
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender** and confirm the address from the email Brevo sends. Authenticating a domain you own gives the best delivery.
3. **SMTP & API → API Keys → Generate a new API key**.
4. Set `MAIL_PROVIDER=brevo`, `BREVO_API_KEY=<key>`, `MAIL_FROM=<the verified sender>`.

SendGrid (`MAIL_PROVIDER=sendgrid`) and Gmail SMTP (`MAIL_PROVIDER=gmail`) also work; Gmail is handy locally.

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

Production has three parts, all on free plans to start:

| Part | Where | Notes |
| :--- | :--- | :--- |
| Frontend | [Vercel](https://vercel.com) | Builds `frontend/`. `frontend/vercel.json` forwards `/api/*` to the backend, so the site and API share one address and the sign-in cookie stays first-party. |
| Backend + Redis | [Render](https://render.com) | `render.yaml` (Blueprint) creates the API and a Key Value (Redis) instance in Singapore. |
| Database | [Neon](https://neon.tech) | Postgres. The schema is created automatically on first start. |

**First deploy**

1. **Neon**: create a project (region: AWS Singapore) and copy its connection string.
2. **Brevo**: verify a sender and create an API key (see [Setting up email](#setting-up-email-brevo)).
3. **Render**: New → Blueprint → pick this repository. Fill in the values it asks for: `DATABASE_URL` (Neon), `FRONTEND_URL` (the Vercel address), Brevo, Google and Razorpay settings. `JWT_SECRET` is generated for you.
4. **Vercel**: Add New → Project → this repository, **Root Directory `frontend`**. Make sure the Render address in `frontend/vercel.json` matches the API's address in Render (currently `taskflow-api-mjnu.onrender.com`).
5. **Google sign-in**: in Google Cloud Console → Credentials, add `https://<vercel address>/api/auth/google/callback` as an authorised redirect URI.
6. **Razorpay**: add a webhook to `https://<vercel address>/api/billing/webhook` (see [Billing](#billing)).

After that, every push to `main` redeploys both automatically.

**Free-plan limits to know about**
- Render's free backend sleeps after 15 minutes without visitors; the next visit takes about a minute. Upgrading the service to Starter ($7/month) keeps it awake. Nothing in the code changes.
- Render's free plan blocks SMTP, which is why production uses Brevo's HTTP API.
- Neon's free plan has 1 GB of storage, shared by data and file attachments.
- Render's free Key Value keeps data in memory only. A restart clears rate-limit counters and sign-out flags, which is harmless: sessions themselves live in Postgres.

The backend's readiness check is `GET /health/ready` (Postgres and Redis reachable).

## Backups

Neon keeps a short history of the database that you can restore from (Neon dashboard → Backup & Restore; the window depends on your Neon plan). For your own copies, run this from any computer with Postgres tools installed:

```bash
pg_dump --format=custom --no-owner "<Neon connection string>" > taskflow-$(date +%Y%m%d).dump
# restore into an empty database:
pg_restore --no-owner --dbname "<connection string>" taskflow-YYYYMMDD.dump
```

Test a restore every now and then.

## Monitoring

- **Logs**: in production the backend writes one JSON line per request (request ID, user, workspace, status, duration). Follow them in Render → taskflow-api → Logs. Server errors return a `requestId` that matches the log line.
- **Errors**: set `SENTRY_DSN` (backend) to send unexpected errors to [Sentry](https://sentry.io). For the frontend, set `VITE_SENTRY_DSN` in Vercel's environment variables. Cookies and auth headers are never sent.
- **Health**: `GET /health` (process up) and `GET /health/ready` (database and Redis reachable).

## Billing

| Plan | Price | Limits |
| :--- | :--- | :--- |
| Free | ₹0 | 5 members (pending invitations count), 100 tasks, 50 MB of files |
| Pro | ₹799 / month per workspace | Unlimited members and tasks, 500 MB of files |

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
   - URL: `https://<vercel address>/api/billing/webhook`
   - Secret: any long random string; put the same value in `RAZORPAY_WEBHOOK_SECRET`
   - Events: all `subscription.*` events (at least activated, charged, pending, halted, cancelled, completed, paused, resumed).
5. Redeploy the backend and upgrade a test workspace using Razorpay's [test cards](https://razorpay.com/docs/payments/payments/test-card-details/).
6. When everything works, repeat steps 2–4 in **Live mode** (live keys, live plan, live webhook) and update the values in Render → taskflow-api → Environment.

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
render.yaml             Render Blueprint (backend + Key Value)
```

---

Built with ❤️ by [Amruthavarshini19](https://github.com/Amruthavarshini19)
