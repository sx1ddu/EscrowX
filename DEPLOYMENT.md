# EscrowX Production Deployment Guide

This document describes the complete runtime topology, backing service requirements, environment configuration, security setup, database migration workflow, health probes, and verification checklist required to deploy EscrowX to staging or production.

---

## 1. Deployment Architecture

EscrowX consists of three independently deployable application processes backed by MongoDB, Redis, and external SaaS providers:

1. **Frontend Static Client (`client/`)**
   - Built with Vite (`npm run build`) to static assets in `client/dist/`.
   - Deployed on Vercel or any CDN/static host supporting client-side SPA routing (`client/vercel.json` rewrites `/(.*) -> /index.html`).
2. **Backend HTTP & Socket.IO API (`server/src/server.js`)**
   - Node.js 22 LTS + Express 5 + Socket.IO server (`npm start`, default port `5000`).
   - Run behind a TLS-terminating reverse proxy with `TRUST_PROXY=1` so client IP addresses (`express-rate-limit` & audit logs) and `Secure` cookies work accurately.
3. **Background Worker (`server/src/worker.js`)**
   - Handles delayed auto-release schedules, durable webhook inbox processing (`PaymentEvent`), gateway refund submission/polling (`Refund`), transactional outbox dispatch (`OutboxEvent`), and scheduled MongoDB sweepers.
   - Can run **standalone** (`npm run worker` with `RUN_WORKER_IN_API=false` on API instances) or **embedded** inside the API process (`RUN_WORKER_IN_API=true`) for small single-instance deployments.
4. **MongoDB Replica Set (Mandatory)**
   - Multi-document ACID transactions require a MongoDB replica set (`MongoDB Atlas` or self-managed `--replSet`).
   - On startup (non-test environments), `server/src/config/db.js` executes `{ hello: 1 }` and refuses to boot if `setName` is absent.
5. **Redis (Recommended / Fail-Open)**
   - Used for Bull job queues and version-keyed catalog caching.
   - If Redis becomes unreachable, catalog endpoints fall back to MongoDB queries and time-critical background work continues through MongoDB sweepers (`server/src/jobs/scheduler.js`).

> **Scaling Note**: In a multi-replica deployment, run only **one** API instance with `RUN_SWEEPERS=true` (or run a single dedicated `worker` replica with `RUN_WORKER_IN_API=false` on API containers) to minimize redundant sweeper polling. Socket.IO currently operates as a single-instance server; sticky sessions or a Redis adapter are required before scaling Socket.IO across multiple API nodes.

---

## 2. External Service Prerequisites

Before provisioning environments, configure accounts and credentials for:
1. **MongoDB Atlas** (or replica-set cluster) with network access and TLS enabled.
2. **Managed Redis** (Upstash, Redis Cloud, Render Redis, or AWS ElastiCache) — optional but recommended for queued job throughput.
3. **Razorpay Account**:
   - API Key ID and Key Secret.
   - Configure a Webhook endpoint pointing to `https://<api-domain>/api/payments/webhook` with events `payment.captured`, `payment.failed`, `refund.processed`, and `refund.failed` enabled, and copy the Webhook Secret.
4. **Cloudinary Account**: Cloud name, API key, and API secret for product image and user avatar uploads.
5. **SMTP Mail Provider**: Host, port, credentials, and verified sender email for OTP verification, password reset codes, transaction alerts, and operational failure alerts (`ADMIN_ALERT_EMAIL`).
6. **OAuth Providers (Optional)**: Google OAuth 2.0 and GitHub OAuth Apps with callback URLs set to:
   - `https://<api-domain>/api/auth/google/callback`
   - `https://<api-domain>/api/auth/github/callback`

---

## 3. Environment Variable Reference

### Backend (`server/.env`)

All environment variables are validated at startup by `server/src/config/env.js`. When `NODE_ENV=production`, startup aborts if placeholder secrets or secrets shorter than 32 characters are supplied for `JWT_ACCESS_SECRET` or `OTP_PEPPER`.

| Variable | Required | Default | Description |
|---|---|---|---|
| `NODE_ENV` | Yes | `development` | `development`, `test`, or `production` |
| `PORT` | Yes | `5000` | HTTP and Socket.IO listen port |
| `CLIENT_URL` | Yes | `http://localhost:5173` | Allowed CORS origin & post-OAuth redirect base URL |
| `SERVER_URL` | Yes | `http://localhost:5000` | Public API URL used for OAuth callbacks (`BACKEND_URL` alias supported) |
| `TRUST_PROXY` | Prod: `1` | `0` | Reverse proxy hops to trust (`1` behind Vercel/Render/Nginx/ALB) |
| `LOG_LEVEL` | No | `info` | Winston structured logging verbosity |
| `MONGO_URI` | Yes | `mongodb://localhost:27017/escrowx` | MongoDB Replica Set connection string |
| `DB_NAME` | Yes | `escrowx` | Target MongoDB database name |
| `REDIS_URL` | No | `redis://localhost:6379` | Redis connection URL (`rediss://` for TLS) |
| `JWT_ACCESS_SECRET` | Yes | — | Min 32-char random hex/secret for signing access JWTs |
| `JWT_ACCESS_EXPIRES` | No | `15m` | Short-lived access token lifetime |
| `JWT_REFRESH_TTL_DAYS` | No | `7` | Rotating refresh token family expiry in days (`1`–`90`) |
| `OTP_PEPPER` | Yes | — | Min 32-char random hex/secret used to hash OTPs at rest |
| `BANK_DATA_ENCRYPTION_KEY` | Yes (for payouts) | — | Exact 32-byte key (64 hex chars or 32-byte base64) for `AES-256-GCM` encryption (`BANK_DATA_KEY` alias supported) |
| `COOKIE_SAMESITE` | Yes (prod) | `lax` | Use `none` when frontend and API reside on different domains over HTTPS; `lax` for same-site hosting |
| `PAYOUTS_ENABLED` | Yes | `false` | Set `true` to enable seller withdrawal requests (`503` maintenance response when `false`) |
| `FINANCIAL_MAINTENANCE` | No | `false` | Set `true` during maintenance/migrations to halt money-moving endpoints & background financial jobs safely |
| `RUN_WORKER_IN_API` | No | `true` | `true` embeds worker loops in `server.js`; `false` requires running `npm run worker` separately |
| `RUN_SWEEPERS` | No | `true` | Enables periodic MongoDB recovery sweepers & nightly reconciliation |
| `RAZORPAY_KEY_ID` | Yes | `""` | Razorpay public key ID |
| `RAZORPAY_KEY_SECRET` | Yes | `""` | Razorpay secret key |
| `RAZORPAY_WEBHOOK_SECRET` | Yes | `""` | Webhook HMAC-SHA256 verification secret |
| `RAZORPAY_AUTO_CAPTURE` | No | `true` | Indicates gateway auto-capture configuration |
| `CLOUDINARY_CLOUD_NAME` | Yes | `""` | Cloudinary cloud identifier |
| `CLOUDINARY_API_KEY` | Yes | `""` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Yes | `""` | Cloudinary API secret |
| `GOOGLE_CLIENT_ID` | No | `""` | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | No | `""` | Google OAuth client secret |
| `GITHUB_CLIENT_ID` | No | `""` | GitHub OAuth client ID |
| `GITHUB_CLIENT_SECRET` | No | `""` | GitHub OAuth client secret |
| `SMTP_HOST` | Yes | `""` | SMTP server hostname |
| `SMTP_PORT` | Yes | `587` | SMTP server port |
| `SMTP_USER` | Yes | `""` | SMTP authentication username |
| `SMTP_PASS` | Yes | `""` | SMTP authentication password / app password |
| `EMAIL_FROM` | Yes | `EscrowX <noreply@escrowx.com>` | Verified sender header for outgoing email |
| `ADMIN_ALERT_EMAIL` | Recommended | `""` | Recipient email for reconciliation mismatch and orphan-refund operational alerts |
| `GEMINI_API_KEY` | No | `""` | Optional external Google Gemini API key for background listing/dispute enrichment jobs |
| `AI_DAILY_LIMIT` | No | `200` | Daily cap on background external enrichment calls |

#### Generating Cryptographic Production Secrets
```bash
node -e "console.log('JWT_ACCESS_SECRET=' + crypto.randomBytes(32).toString('hex'))"
node -e "console.log('OTP_PEPPER=' + crypto.randomBytes(32).toString('hex'))"
node -e "console.log('BANK_DATA_ENCRYPTION_KEY=' + crypto.randomBytes(32).toString('hex'))"
```

#### Business Policy Overrides (Optional)
All financial & operational timing limits default cleanly in `server/src/config/business.js` and may be overridden via environment variables without code edits:
- `SHIP_BY_DAYS` (default `5`), `NO_SHOW_GRACE_DAYS` (default `3`), `REVIEW_WINDOW_DAYS` (default `7`)
- `RESERVATION_TTL_MINUTES` (default `30`), `MAX_PENDING_ORDERS_PER_BUYER` (default `3`)
- `PLATFORM_FEE_BPS` (default `200`, i.e., `2.0%`)
- `PAYOUT_MIN_PAISE` (default `10000` = ₹100.00), `PAYOUT_MAX_PAISE` (default `20000000` = ₹2,00,000.00), `MAX_OPEN_PAYOUTS` (default `1`)
- `POST_REFUND_PRODUCT_STATUS` (default `paused`)

### Frontend (`client/.env`)

| Variable | Required | Default | Description |
|---|---|---|---|
| `VITE_API_URL` | Yes | `http://localhost:5000/api` | Base URL of backend REST API (`https://<api-domain>/api`) |
| `VITE_SOCKET_URL` | Yes | `http://localhost:5000` | Base URL of Socket.IO server (`https://<api-domain>`) |
| `VITE_RAZORPAY_KEY_ID` | No | `""` | Fallback Razorpay Key ID (payment order API also supplies `keyId`) |

---

## 4. Build & Deployment Steps

### Step 1: Build & Deploy the Frontend (`client/`)
1. Set `VITE_API_URL`, `VITE_SOCKET_URL`, and `VITE_RAZORPAY_KEY_ID` in your hosting provider (e.g., Vercel).
2. Root directory: `client`
3. Install command: `npm ci`
4. Build command: `npm run build`
5. Output directory: `dist`
6. Confirm SPA routing rewrites all paths to `/index.html` (`client/vercel.json` is already included).

### Step 2: Deploy the Backend API & Worker (`server/`)
1. Root directory: `server`
2. Install command: `npm ci --omit=dev` (or `npm ci`)
3. Configure all production environment variables listed in Section 3.
   - If frontend and API use **different domains** (e.g., `app.example.com` and `api.example.com`), you **must** set:
     ```env
     COOKIE_SAMESITE=none
     CLIENT_URL=https://app.example.com
     TRUST_PROXY=1
     ```
     so rotating `HttpOnly` refresh cookies are sent over cross-site HTTPS requests.
4. **Health Check Configuration**:
   - Configure platform liveness probe: `GET /health/live` (`200 OK`)
   - Configure readiness / load balancer probe: `GET /health/ready` (`200 OK` when MongoDB replica set is healthy; automatically returns `503` during `SIGTERM` graceful drain).
5. **Start Commands**:
   - **Single-service deployment**: Start API with `npm start` and keep `RUN_WORKER_IN_API=true`.
   - **Recommended split deployment**:
     - Web service: `npm start` with `RUN_WORKER_IN_API=false`
     - Worker service: `npm run worker` with `RUN_SWEEPERS=true`

### Step 3: Upgrading / Migrating an Existing Database (`M-00`–`M-14`)
When migrating pre-existing legacy data into the current integer-paise & double-entry schema:

```bash
cd server

# 1. Create a full database backup before any mutation
mongodump --uri="$MONGO_URI" --archive=pre-migration-backup.archive --gzip

# 2. Stop legacy processes and place application in maintenance mode
# Set FINANCIAL_MAINTENANCE=true

# 3. Inspect legacy data & produce manual review report without mutating DB
FINANCIAL_MAINTENANCE=true npm run migrate:db -- --mode=dry-run

# 4. Execute transactional/idempotent migrations
FINANCIAL_MAINTENANCE=true npm run migrate:db -- --mode=apply --i-understand-the-risks

# 5. Verify all schema invariants and R1–R9 ledger checks
FINANCIAL_MAINTENANCE=true npm run migrate:db -- --mode=verify
```
Do not disable `FINANCIAL_MAINTENANCE` until `verify` passes and any manual reconciliation items reported in the generated checklist are resolved.

---

## 5. Post-Deployment Verification Checklist

1. **Readiness Probe**: `curl -sS https://<api-domain>/health/ready` returns `{"status":"ok","mongo":"up","redis":"up"}` (or `"redis":"degraded"` if Redis is intentionally omitted).
2. **Authentication & Cookie Rotation**: Register/sign in via browser, verify `/api/auth/refresh-token` succeeds on page reload (requiring `X-EscrowX-CSRF: 1` and `HttpOnly` cookie), and confirm zero tokens appear in `localStorage`.
3. **CORS & Socket.IO Handshake**: Open DevTools Console/Network on `CLIENT_URL` and confirm WebSocket upgrade connects cleanly without CORS or `401` errors.
4. **Webhook Signature Verification**: Trigger a test event from the Razorpay Dashboard and confirm `200 {"received":true}` and corresponding `PaymentEvent` processing.
5. **Reconciliation Check**: Sign in as an admin account and visit `/admin/reconciliation` to verify all invariants `R1`–`R9` report `PASS`.
6. **Scheduled Graceful Shutdown**: Confirm process termination sends `SIGTERM` allowing up to `15s` connection & worker drain cleanly without dropping HTTP requests.
