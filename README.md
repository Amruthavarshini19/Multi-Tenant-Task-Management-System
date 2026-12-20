# TaskFlow – Multi-Tenant Task Management

[![CI](https://github.com/Amruthavarshini19/Multi-Tenant-Task-Management-System/actions/workflows/ci.yml/badge.svg)](https://github.com/Amruthavarshini19/Multi-Tenant-Task-Management-System/actions/workflows/ci.yml)
![Node 22](https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white)
![React 19](https://img.shields.io/badge/react-19-61DAFB?logo=react&logoColor=black)
![PostgreSQL 16](https://img.shields.io/badge/postgres-16-4169E1?logo=postgresql&logoColor=white)

A SaaS task manager for small teams: workspaces, projects with custom boards, live updates, @mentions, file attachments and Razorpay subscriptions. Every workspace's data is isolated, and one account can belong to several workspaces.

**Live:** https://taskflow-teams.vercel.app · **[Try the live demo](https://taskflow-teams.vercel.app)**: one click gives you your own sample workspace with a team and projects, no sign-up needed.

> Hosted on free plans, so the first request after a quiet spell can take up to a minute while the server wakes up. Payments run in Razorpay **test mode**: use card `4718 6091 0820 4366`, any future expiry and any CVV.

![Project board](docs/screenshots/board.jpg)

| | |
| :---: | :---: |
| ![Dashboard](docs/screenshots/dashboard.jpg) **Dashboard** | ![Task details](docs/screenshots/task.jpg) **Task details: comments, checklist, files, history** |
| ![List view](docs/screenshots/list.jpg) **Sortable list view** | ![Notifications](docs/screenshots/notifications.jpg) **@mentions and notifications** |
| ![Dark mode](docs/screenshots/board-dark.jpg) **Dark mode** | ![Billing](docs/screenshots/billing.jpg) **Plans and Razorpay billing** |

## Features

- **Workspaces and roles**: create several workspaces and switch between them. Admins manage people, projects and billing; members see every task in the projects they can access, comment on any of them, and change the ones assigned to them.
- **Projects and boards**: each project has its own columns (rename, add, reorder), drag-and-drop with saved order, a sortable list view, and private projects visible only to chosen members.
- **Tasks**: priorities, labels, due dates with overdue highlighting, checklists, file attachments with image preview, comments with @mentions, and a full change history.
- **My work**: everything assigned to you across projects, grouped into overdue, today, this week and later.
- **Live updates**: boards, lists, the sidebar and the notification bell update instantly when teammates make changes.
- **Notifications**: in-app bell plus email for assignments, mentions and tasks due tomorrow (can be turned off).
- **Invitations and real email addresses**: invite by email; sign-up and invites reject throwaway domains, check the domain's mail servers, and require clicking an emailed link. Google sign-in is supported.
- **Audit log**: who did what and when, with filters, paging and CSV export.
- **Plans and billing**: Free (5 members, 100 tasks) and Pro (₹799 per workspace per month) through Razorpay subscriptions.
- **One-click demo**: a private, pre-filled workspace for each visitor, deleted after 24 hours.
- **Onboarding**: new workspaces start with example tasks and a getting-started checklist.

## Engineering highlights

- **Tenant isolation**: every query is scoped by workspace and checked against the caller's membership. Tests cover access across workspaces and private projects.
- **Sessions**: 15-minute access tokens kept only in memory, and rotating refresh tokens in an `httpOnly` cookie, stored hashed. Redis flags make sign-outs, role changes and removals take effect immediately rather than when the token expires.
- **Live updates**: Server-Sent Events, fanned out through Redis pub/sub so it works across several backend instances. Events carry only IDs; browsers refetch with their own permissions, so private data never leaks through the stream.
- **Ordering**: fractional positions let drag-and-drop reorder a task with a single-row update.
- **Payments**: Razorpay checkout signatures are verified on the server, and webhooks are checked with an HMAC over the raw request body. Webhooks can arrive out of order or more than once and are handled safely.
- **Schema migrations**: numbered SQL files applied at start-up under a Postgres advisory lock, so several instances can start at once safely.
- **Abuse protection**: Redis-backed rate limits keyed by the visitor's real IP (the proxy chain Vercel → Cloudflare → Render is accounted for), account lockout, and demo workspaces capped per network and in total.
- **Demo sandbox**: demo accounts use the reserved `.invalid` email domain, so no email is ever sent to them. Risky actions are switched off for them, and an hourly job deletes expired demos and ends their sessions.
- **Testing**: 61 API tests (Node's test runner and supertest) against real Postgres and Redis, plus frontend lint and build, `npm audit` and Docker builds in CI.

## Architecture

```mermaid
flowchart LR
    U[Browser<br/>React 19 SPA] -->|HTTPS| V[Vercel<br/>static site + /api proxy]
    V -->|/api/*| A[Render<br/>Node 22 · Express API]
    A --> P[(Neon<br/>PostgreSQL 16)]
    A <--> R[(Render Key Value<br/>Redis: sessions, rate limits,<br/>pub/sub for live updates)]
    A -->|subscriptions| Z[Razorpay]
    Z -->|signed webhooks| V
    A -->|transactional email| B[Brevo]
    G[GitHub Actions<br/>CI + keep-awake ping] -.-> A
```

The site and the API share one address: Vercel serves the React app and forwards `/api/*` to Render. That keeps the sign-in cookie first-party and avoids CORS. Locally, Docker Compose runs the same pieces behind nginx.

## Tech stack

| Layer | Technology |
| :--- | :--- |
| Frontend | React 19, React Router 7, Tailwind CSS 4, Lucide icons, Vite |
| Backend | Node.js 22, Express 4, `pg` (plain SQL with versioned migrations), Multer |
| Data | PostgreSQL 16 (Neon), Redis 7 (sessions, rate limits, pub/sub, job locks) |
| Real time | Server-Sent Events over Redis pub/sub |
| Email | Brevo HTTP API (Gmail SMTP and SendGrid also supported) |
| Payments | Razorpay subscriptions and webhooks |
| Hosting | Vercel (frontend), Render (API + Key Value), Neon (Postgres) |
| Tooling | GitHub Actions CI, Dependabot, Docker Compose for local development |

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
| `DEMO_ENABLED`, `DEMO_TTL_HOURS`, `DEMO_MAX_WORKSPACES`, `DEMO_STORAGE_MB` | no | One-click demo: on by default; demos last 24 hours, at most 200 at once, 5 MB of files each. Set `DEMO_ENABLED=false` to turn it off. |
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

A second workflow (`keep-awake.yml`) pings the API every 10 minutes so Render's free plan doesn't put it to sleep. Disable it in the Actions tab if you upgrade or don't need it.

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
    modules/            auth, users, invites, organizations, projects, tasks,
                        notifications, audit, billing, demo, events (live updates)
    middlewares/        auth, roles, rate limits, errors
    jobs/               Due-date reminders, demo clean-up
    utils/              Email, notifications, live-update events, monitoring
  test/                 API tests
frontend/
  src/
    pages/              One file per screen
    components/         Board, list, task drawer, mentions, notifications, sidebar
    contexts/           Auth (session), projects and theme
    lib/                HTTP client (token refresh), live updates, monitoring
    config/site.js      Business details shown on the public and legal pages
docs/screenshots/       Images used in this README
nginx/                  Local reverse proxy (Docker)
render.yaml             Render Blueprint (backend + Key Value)
.github/workflows/      CI and the keep-awake ping
```

---

Built with ❤️ by [Amruthavarshini19](https://github.com/Amruthavarshini19)
