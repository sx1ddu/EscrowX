# EscrowX

**An escrow marketplace where the buyer's money is held by the platform until the item arrives.**
React 19 + Express 5 + MongoDB, with a double-entry ledger, integer-paise money, durable webhook
processing and a transactional outbox.

---

## Contents

1. [Overview](#1-overview)
2. [Features](#2-features)
3. [Technology stack](#3-technology-stack)
4. [Architecture](#4-architecture)
5. [Financial architecture](#5-financial-architecture)
6. [Security](#6-security)
7. [Database design](#7-database-design)
8. [Installation and local development](#8-installation-and-local-development)
9. [Testing](#9-testing)
10. [Performance metrics](#10-performance-metrics)
11. [Project status](#11-project-status)
12. [Project structure](#12-project-structure)
13. [Deployment](#13-deployment)
14. [Future improvements](#14-future-improvements)
15. [Interview discussion points](#15-interview-discussion-points)

---

## 1. Overview

**Problem.** In peer-to-peer marketplaces one side always takes the risk: the buyer pays and hopes the
item ships, or the seller ships and hopes to be paid.

**What EscrowX does.** The buyer pays through Razorpay and the money is held by the platform. The order
moves through a strict state machine:

1. The seller ships and marks the order delivered.
2. The buyer confirms delivery, or a review window expires. Only then is the money released to the
   seller's balance, minus a 2 % platform fee.
3. If something goes wrong, either party can open a dispute and an administrator decides who gets the
   money. Refunds go back to the original payment method.

**Who it is for.**

- **Buyers** who want protection.
- **Sellers** who want guaranteed payment.
- **Administrators** who arbitrate disputes, process payouts and reconcile the books.

**Why it is interesting technically.** Every rupee is tracked in a double-entry journal. State changes
and their money movements commit in one MongoDB transaction. Payment webhooks are stored before they are
processed. Side effects such as emails, queue jobs and socket events go through an outbox, so a crash
can't lose money or double-spend it.

## 2. Features

Only features that exist in this codebase are listed.

**Buyer**
- Browse, search (MongoDB text index), filter and sort listings.
- Place an order. This reserves the item for 30 minutes.
- Pay with Razorpay Checkout.
- See live order status, with a timeline and deadline countdowns.
- Confirm delivery to release funds.
- Claim a refund if the seller misses the 5-day ship-by deadline.
- Open a dispute (reason plus written description).
- Follow your refunds.
- Chat with sellers about a listing.
- Review the seller after release.

**Seller**
- Create, edit, pause and delete listings, with optional AI-generated descriptions.
- Mark orders delivered, with a tracking ID.
- Cancel a funded order, which fully refunds the buyer.
- See your wallet: available, reserved for payout, and in escrow.
- See a ledger statement of your account.
- Request bank payouts. Bank account numbers are encrypted at rest.

**Administrator**
- Dashboard with GMV and platform-fee figures.
- User management: ban and unban. A ban revokes all sessions immediately.
- Dispute arbitration: start review, then resolve for the buyer (refund) or the seller (release).
- Payout processing: approve, complete with a bank UTR, fail or reject. Viewing decrypted bank details
  is audited.
- Refund operations: retry, or settle manually with a reference.
- Reconciliation report (checks R1–R9).
- Ledger correction by reversal and adjustment.
- Projection rebuild.
- Audit log.
- Legacy v1 transaction viewer.

**Financial**
- Integer paise everywhere.
- Double-entry journal with immutable entries.
- Idempotency keys on every money movement.
- Escrow state machine with 14 guarded transitions.
- Durable webhook inbox.
- Orphan-capture refunds, for payments that arrive after an order closed.
- Payout reservation.
- Nightly reconciliation with admin alerts.
- `FINANCIAL_MAINTENANCE` switch that freezes all money movement.

**Security**
- Short-lived JWT access tokens (15 min), held in memory on the client.
- Rotating, hashed refresh tokens in an httpOnly cookie, with reuse detection.
- Email OTP verification.
- Rate limiting.
- Zod validation on every route.
- Ownership checks.
- Webhook HMAC verification.
- AES-256-GCM encryption of bank account numbers.
- Append-only audit log.

**Real-time**
- Socket.IO pushes order, payment, refund, payout, dispute and chat events.
- The client refreshes the affected data when an event arrives.

**AI (optional, Google Gemini)**
- Generated listing descriptions.
- An *advisory* risk score on new disputes. It is shown to admins and never decides anything.

## 3. Technology stack

| Area | Technology |
|---|---|
| Frontend | React 19, Vite 8, React Router 7, Tailwind CSS 3, lucide-react, recharts |
| Client state | Redux Toolkit for the session; TanStack Query 5 for server data |
| Forms | react-hook-form + Zod |
| Backend | Node.js 22, Express 5 (modular monolith) |
| Database | MongoDB 7 **replica set** (multi-document ACID transactions), Mongoose 9 |
| Authentication | JWT (access) + opaque rotating refresh tokens, bcrypt, email OTP, Passport (Google, GitHub OAuth) |
| Payments | Razorpay Orders, Checkout, Payments, Refunds, Webhooks |
| Financial accounting | Own double-entry journal (`JournalEntry`) with balance projections (`LedgerAccount`) |
| Background processing | MongoDB transactional outbox and deadline sweepers; Bull 4 on Redis (optional accelerator) |
| Real-time | Socket.IO 4 |
| External services | Cloudinary (images), SMTP via Nodemailer 10 (email), Google Gemini (AI) |
| Testing | `node:test`, Supertest, mongodb-memory-server (replica set), fast-check (property tests), Vitest + Testing Library + MSW, playwright-core (browser E2E), autocannon (load) |
| Deployment | Static SPA (Vercel or any CDN), Node API and worker (Render, Railway or any container host), MongoDB Atlas, managed Redis, GitHub Actions CI |

## 4. Architecture

### 4.1 High level

EscrowX is a **modular monolith**. There is one Express codebase with clear modules (auth, catalog,
orders/escrow, payments, ledger, refunds, payouts, disputes, chat, admin). It can run as one process,
or as an API process plus a separate worker process from the same code.

```mermaid
flowchart LR
  subgraph Browser
    SPA[React SPA<br/>Redux session + TanStack Query]
  end
  subgraph API["Node.js API (Express 5)"]
    R[Routes + Zod validation] --> C[Thin controllers]
    C --> S[Domain services<br/>escrow · ledger · payment · refund · payout · dispute]
    S --> T[(MongoDB transaction)]
    IO[Socket.IO]
  end
  subgraph Worker["Worker (in the API process or standalone)"]
    OB[Outbox dispatcher]
    SW[Deadline sweepers]
    BQ[Bull consumers]
  end
  SPA -- HTTPS JSON + Bearer token --> R
  SPA <-- events --> IO
  T --> DB[(MongoDB replica set)]
  OB --> DB
  SW --> DB
  BQ <--> RD[(Redis - optional)]
  S -- outside transactions --> RZP[Razorpay API]
  RZP -- signed webhooks --> R
  OB --> SMTP[SMTP] & IO
```

### 4.2 Backend modules

| Module | Responsibility (key files in `server/src`) |
|---|---|
| Auth | Register, OTP, login, refresh rotation, OAuth, bans (`services/auth.service.js`, `token.service.js`, `otp.service.js`) |
| Catalog | Listings, search, reservation claim, cache (`product.service.js`, `productCache.js`) |
| Orders and escrow | Order creation, state machine, the **single writer** of `escrowStatus` (`escrowStateMachine.js`, `escrowTransition.js`, `escrow.service.js`, `order.service.js`) |
| Payments | Payment attempts, checkout verification, capture recording, manual capture (`payment.service.js`, `razorpayGateway.js`) |
| Webhooks | Signed inbox, de-duplication, retries (`webhook.service.js`) |
| Ledger | Journal posting, projections, statements, corrections (`ledger.service.js`, `ledgerAccounts.js`) |
| Refunds and payouts | Gateway refunds with lookup-before-create; payout lifecycle (`refund.service.js`, `payout.service.js`) |
| Disputes | Raise, review, resolve (`dispute.service.js`) |
| Reliability | Outbox, sweepers, queues (`outbox.service.js`, `jobs/*`) |
| Reconciliation | Checks R1–R9 and projection rebuild (`reconciliation.service.js`) |

### 4.3 Frontend structure

- **Routing.** Routes are lazy-loaded with `React.lazy`. `ProtectedRoute` and `RoleRoute` guard
  pages by session and role. A top-level `ErrorBoundary` keeps a single broken page from blanking the
  whole app.
- **Session.** The access token lives only in Redux memory, never in `localStorage`. On start,
  `AuthBootstrap` restores the session from the refresh cookie. Refresh is *single-flight*: concurrent
  callers share one request.
- **API client.** Axios with a 401 interceptor that refreshes once and replays the request. Endpoints
  are listed in `api/endpoints.js`.
- **Server data.** TanStack Query, with query keys in `api/queryKeys.js`. Socket events invalidate the
  affected queries.

### 4.4 Request lifecycle

Every request passes through these stages in order:

1. `requestId`
2. `helmet`
3. `cors` (single origin)
4. body parser (1 MB limit)
5. `sanitizeNoSQL`
6. rate limiter
7. `protect` (Bearer JWT, ban and token-version check)
8. `authorize(role)`
9. `financialMaintenance`, on money-moving routes
10. `validate(zod)`, which exposes `req.valid`
11. controller
12. service, which runs `runInTransaction`

Errors go to a central handler that returns `{ success:false, message, error:{ code, requestId } }`. It
never returns stack traces outside development.

### 4.5 Payment lifecycle

```mermaid
sequenceDiagram
  participant B as Buyer (SPA)
  participant A as API
  participant R as Razorpay
  participant DB as MongoDB
  B->>A: POST /orders  (reserve product, order = pending)
  B->>A: POST /payments/create-order
  A->>R: orders.create (outside any transaction)
  A->>DB: PaymentAttempt(created)
  B->>R: Checkout (card / UPI)
  R-->>B: order_id, payment_id, signature
  B->>A: POST /payments/verify
  A->>A: verify HMAC(order_id|payment_id)
  A->>R: payments.fetch (amount, currency, status)
  A->>DB: txn: attempt captured + order pending→funded (E-01) + FUND journal + audit + outbox
  A-->>B: status "funded" (only now does the UI show success)
  R-->>A: webhook payment.captured (signed)
  A->>DB: PaymentEvent stored (dedup by event id), processed idempotently → "already recorded"
```

If the order already closed (reservation expired or cancelled) when the capture arrives, the money is
not lost. It is booked as an **orphan capture**: an `ORPHAN_CAPTURE` journal entry plus an automatic
refund.

With `RAZORPAY_AUTO_CAPTURE=false`, authorized payments are captured by the worker. It uses the
`CAPTURE_PAYMENT` outbox event, with a `captureAuthorized` sweeper as backstop.

### 4.6 Escrow lifecycle

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> funded: E-01 payment captured (system)
  pending --> cancelled: E-02 buyer/seller cancel · E-03 reservation expired
  funded --> delivered: E-04 seller marks delivered
  funded --> released: E-05 buyer confirms early
  delivered --> released: E-06 buyer confirms · E-07 auto-release after review window
  funded --> disputed: E-08 dispute
  delivered --> disputed: E-09 dispute (inside window)
  disputed --> released: E-10 admin resolves for seller
  disputed --> refunded: E-11 admin resolves for buyer
  funded --> refunded: E-12 buyer claim after ship-by · E-13 no-show sweeper · E-14 seller cancels
  released --> [*]
  refunded --> [*]
  cancelled --> [*]
```

`transitionOrder()` is the only code allowed to change `escrowStatus`. An architecture test enforces
this. Each transition is one conditional `findOneAndUpdate`, filtered on the expected current state, the
acting party and the deadline guard. Of two concurrent requests, exactly one can win.

### 4.7 Webhook processing, transactional outbox and the worker

```mermaid
flowchart TD
  W[Razorpay webhook] -->|HMAC check on raw body| E[(PaymentEvent inbox<br/>unique providerEventId)]
  E -->|queue if Redis up, else in-process| P[processEvent: atomic claim, idempotent handler]
  P -->|failure| RP[retry_pending + back-off] --> SW[retryPaymentEvents sweeper]
  subgraph "Inside every money transaction"
    TX[state change + journal + audit] --> OX[(OutboxEvent rows)]
  end
  OX --> D[Outbox dispatcher: claim → handler → done]
  D -->|Redis up| BQ[Bull job, acknowledged by Redis]
  D -->|Redis down| IN[run the job in-process]
  D -->|error| BO[pending again with back-off; failed + admin alert after 8 attempts]
```

- **External calls never run inside a MongoDB transaction.** This covers Razorpay, email and Socket.IO.
  Services write outbox rows in the transaction, and the dispatcher performs the side effects after
  commit.
- **An event is marked `done` only after its work was durably accepted.** Either Redis acknowledged the
  job, or the job ran. A failed or impossible enqueue leaves the event `pending`.
- **Deadlines are persisted fields, not timers:** `reservedUntil`, `shipByAt`, `autoReleaseAt`.
  Sweepers act on them, so a worker crash only delays work.
- **Two deployment modes.**
  - *Embedded:* `RUN_WORKER_IN_API=true`, the default.
  - *Standalone:* `npm run start:worker`. The standalone worker leaves socket-bound events (`NOTIFY`,
    `ADMIN_ALERT`) to the API process, because the API owns the Socket.IO connections.

### 4.8 Database architecture

MongoDB must run as a replica set, because multi-document transactions require one. The API refuses to
start otherwise.

`runInTransaction()` uses snapshot read concern and majority write concern, and retries transient
errors automatically. Idempotency is enforced by unique indexes on these fields:

- `JournalEntry.idempotencyKey`
- `PaymentEvent.providerEventId`
- `PaymentAttempt.razorpayPaymentId`
- `Refund.idempotencyKey`
- `OutboxEvent.dedupeKey`
- `Payout(seller, clientRequestKey)`

Journal and outbox keys are checked *before* writing inside a transaction. A duplicate-key error
aborts a MongoDB transaction on the server, so catching it would not leave the transaction usable.
Other duplicates propagate out of the transaction and are reported to the caller as "already
recorded".

## 5. Financial architecture

**Integer paise.** All amounts are integers in paise (₹1 = 100 paise). There is no floating-point money
anywhere: schemas reject non-integers, and Zod rejects fractional values at the API.

The fee is `floor(amount × 200 / 10 000)` (2 %, rounded down). The seller receives
`amount − fee`, so the two always add up exactly. A property test checks this.

**Double-entry journal.** Every money movement is one `JournalEntry` whose debits equal its credits.
Validation enforces this before writing. Entries are immutable: Mongoose hooks reject every update and
delete. Mistakes are fixed with a `REVERSAL` entry plus an `ADJUSTMENT` entry, and both are audited.

| Account | Type | Meaning |
|---|---|---|
| `asset:platform_cash` | asset | money the platform holds at Razorpay or the bank |
| `liability:escrow` | liability | buyer money held for funded orders |
| `liability:seller_available:<id>` | liability (projected) | seller balance that can be withdrawn |
| `liability:seller_payout_reserved:<id>` | liability (projected) | seller money locked by a pending payout |
| `liability:refund_payable` | liability | refunds owed to buyers |
| `revenue:platform_fees` | revenue | EscrowX fees |
| `equity:opening_balance` | equity | used only by migrations and corrections |

**Illustrative example: a ₹1,000.00 order.**

| Event | Debit | Credit |
|---|---|---|
| Buyer pays (FUND) | platform_cash 100 000 | escrow 100 000 |
| Buyer confirms (RELEASE) | escrow 100 000 | seller_available 98 000 · platform_fees 2 000 |
| Seller requests ₹500 payout (PAYOUT_REQUESTED) | seller_available 50 000 | seller_payout_reserved 50 000 |
| Admin pays it out (PAYOUT_COMPLETED) | seller_payout_reserved 50 000 | platform_cash 50 000 |

If the order were refunded instead of released:

| Event | Debit | Credit |
|---|---|---|
| REFUND_DECISION | escrow 100 000 | refund_payable 100 000 |
| REFUND_SETTLED (gateway confirms) | refund_payable 100 000 | platform_cash 100 000 |

**Wallet projections.** Seller balances are projected into `LedgerAccount.balanceInPaise` in the *same
transaction* as the journal entry. A debit uses a conditional
`{ balanceInPaise: { $gte: amount } }` update, so a balance can never go negative. Two concurrent
payouts cannot overdraw: one of them fails with `INSUFFICIENT_BALANCE`.

**Idempotency.** Every entry has a deterministic key, for example `fund:<orderId>`,
`release:<orderId>`, `refund_decision:<orderId>` or `payout_complete:<payoutId>`. Retries, duplicate
webhooks and racing workers therefore can't post twice.

**Reconciliation.** The checks run nightly and on demand from the admin page.

| Check | What it verifies |
|---|---|
| R1 | Total debits equal total credits |
| R2 | Every entry balances |
| R3 | Projections match the journal |
| R4 | Escrow balance per order matches its state |
| R5 | Refund payable per refund, plus refunds owed but missing a liability, plus the account total |
| R6 | Accounting equation: assets equal liabilities + revenue + equity |
| R7 | Every captured payment is accounted for exactly once |
| R8 | Recent payments and refunds match what Razorpay reports. It runs nightly or on request, and reports `skipped` without gateway credentials |
| R9 | Payout reserves match open payouts |

**Maintenance.** With `FINANCIAL_MAINTENANCE=true`, every money-moving endpoint returns 503. The
financial sweepers, refund submission and capture jobs also pause, so migrations see a frozen ledger.

## 6. Security

| Protection | Implementation |
|---|---|
| Authentication | 15-minute HS256 JWT checked for issuer, audience and algorithm. Sent only in the `Authorization` header, never read from cookies |
| Sessions | Refresh token: 32 random bytes, stored as SHA-256, httpOnly cookie scoped to `/api/auth`. Rotated on every use; reuse of an old token revokes the whole token family. Logout revokes the refresh-token family. Password reset and bans also bump `tokenVersion`, which invalidates every outstanding access token at once and disconnects sockets |
| CSRF | The only cookie-authenticated endpoints (refresh, logout) require an `X-EscrowX-CSRF` header and a matching `Origin` |
| OTP | 6 digits, peppered HMAC stored, 10-minute expiry, 5 attempts, 60-second resend cooldown, 5 sends per hour |
| Passwords | bcrypt (cost 12). Login takes the same time for unknown emails (dummy hash compare) |
| Authorization | Role middleware plus ownership checks in services (`buyer`/`seller` filters inside the escrow transition itself). A test matrix covers IDOR on orders, payouts, chats, listings and wallets |
| Input validation | Strict Zod schemas on params, query, body and headers; unknown keys are rejected. NoSQL operator keys are stripped. `strictQuery: 'throw'`. Body limit 1 MB |
| Rate limiting | 200 requests / 15 min per IP globally; 10 / 15 min on auth endpoints; 5 / min on payment endpoints |
| Sensitive data | Bank account numbers encrypted with AES-256-GCM; only the last 4 digits are shown; admin decryption is audited. The log redacts passwords, tokens, OTPs and bank fields, and hashes emails |
| Webhooks | HMAC-SHA256 over the raw body with a timing-safe compare. **Fails closed** if the secret is not configured; production refuses to start without it |
| Uploads | JPEG, PNG and WEBP only, checked by MIME type **and** file signature (magic bytes); 5 MB, at most 5 files |
| Audit | Append-only `AuditLog` written in the same transaction as each financial action |
| Headers and CORS | `helmet` defaults; CORS limited to `CLIENT_URL` |

## 7. Database design

| Collection | Purpose | Key constraints and indexes |
|---|---|---|
| `users` | accounts, roles, ban state, `tokenVersion` | unique email; sparse unique `googleId` / `githubId` |
| `products` | listings | text index (title, description, tags); `{status, createdAt}`; `{category, status, priceInPaise}` |
| `orders` | escrow orders and the deadline fields | `{buyer, createdAt}`; `{seller, escrowStatus}`; one index per sweeper: `{escrowStatus, reservedUntil / autoReleaseAt / shipByAt}` |
| `paymentattempts` | one row per Razorpay order | unique `razorpayOrderId`; unique sparse `razorpayPaymentId`; partial unique: one `created` attempt per order |
| `paymentevents` | webhook inbox | unique `providerEventId`; `{status, nextAttemptAt}` |
| `journalentries` | immutable double-entry journal | unique `idempotencyKey`; multikey `postings.accountKey` |
| `ledgeraccounts` | balance projections | unique `key`; `balanceInPaise ≥ 0` |
| `refunds` | buyer refunds | unique `idempotencyKey`; unique sparse `razorpayRefundId` |
| `payouts` | seller withdrawals | unique `(seller, clientRequestKey)`; partial unique: one open payout per seller |
| `outboxevents` | transactional outbox | unique sparse `dedupeKey`; `{status, availableAt}`; TTL on `doneAt` (30 days) |
| `auditlogs` | append-only audit trail | `{actor.userId, createdAt}`; `{target.type, target.id}` |
| `disputes` | disputes | partial unique: one open dispute per order |
| `chats` / `messages` | conversations | unique `(participantsKey, product)`; `{chat, createdAt}` |
| `reviews`, `refreshtokens`, `legacy_transactions` | reviews, hashed refresh tokens, read-only v1 history | |

**Migrations (`server/scripts/migrations`, M-00…M-14).** These upgrade a v1 database: rupees to paise,
the journal, attempts, encryption and message extraction.

Commands:

- `npm run migrate -- --dry-run`
- `npm run migrate -- --apply --backup-path <dump>`
- `npm run migrate -- --verify`

Safeguards:

- `--apply` requires `FINANCIAL_MAINTENANCE=true` and a backup, and runs **apply then verify for each
  step**, stopping at the first failed verification.
- Opening balances are posted **only up to verified cash evidence**: released orders minus completed
  payouts, and documented buyer refunds. Anything unbacked is written to
  `reports/MANUAL_RECONCILIATION.md` and never fabricated.
- M-05b records failed Razorpay lookups as blocking anomalies.
- M-12 is safely re-runnable.
- The destructive M-14 refuses to run without a backup, a 7-day soak and a clean reconciliation.

## 8. Installation and local development

**Requirements.**

- Node.js ≥ 22 and npm ≥ 10.
- A MongoDB **replica set**. Use the bundled `npm run dev:db`, Docker, or MongoDB Atlas.
- Optional: Redis 6+.

```bash
git clone <repo> escrowx && cd escrowx
cp .env.example .env          # adjust as needed; defaults work for local development
npm install                   # installs root tools, then server/ and client/ (separate lockfiles)
npm run dev:db                # terminal 1: local MongoDB replica set on 127.0.0.1:27017 (no Docker)
npm run dev                   # terminal 2: API on :5000 and web app on :5173
```

Open <http://localhost:5173>.

- **Without SMTP**, the registration OTP is printed in the API log. This happens only in development.
- **Without Razorpay test keys**, browsing, listings and chat work, but starting a payment returns an
  error saying the gateway is not configured.

| Command (root) | What it does |
|---|---|
| `npm run dev` | API (`node --watch`) and Vite dev server together; Ctrl+C stops both |
| `npm run dev:server` / `npm run dev:client` | start one app only (same as `npm run dev` inside `server/` or `client/`) |
| `npm run dev:worker` | standalone worker in watch mode (use with `RUN_WORKER_IN_API=false`) |
| `npm run dev:db` | local single-node replica set; data kept in `server/.data/mongo` |
| `npm run build` | production client build plus an import check of every server entry point |
| `npm start` / `npm run start:worker` | production API / production worker |
| `npm test` | all server tests (unit, integration, concurrency, fault, architecture) plus client tests |
| `npm run test:e2e` | browser end-to-end workflows (needs Chrome or Chromium) |
| `npm run lint` | ESLint for server and client |
| `npm run perf` | seeded load test (see §10) |
| `npm run migrate -- <args>` | v1 → v2 database migrations |

Alternative services with Docker:

```bash
docker compose -f server/docker-compose.dev.yml up -d   # MongoDB rs0 + Redis
```

**Environment variables.** See `.env.example`: every variable is documented there. The API reads
`.env` from the repository root (a `server/.env` takes precedence). The client reads only the
`VITE_*` values.

| Service | Required? | Without it |
|---|---|---|
| MongoDB replica set (`MONGO_URI`) | **Yes** | the API refuses to start, with a clear message |
| Razorpay keys and webhook secret | Yes for payments; **mandatory in production** | payments return "gateway not configured"; webhooks are rejected |
| `JWT_ACCESS_SECRET`, `OTP_PEPPER`, `BANK_DATA_ENCRYPTION_KEY` | **Mandatory in production** (≥ 32 chars / 32-byte key) | development uses built-in dev values and warns |
| Redis | Optional | no cache; jobs run through the MongoDB outbox and sweepers |
| SMTP | Required in production for OTP | development prints OTPs to the log |
| Cloudinary | Optional | listing and avatar image upload returns 503 |
| Google / GitHub OAuth | Optional | the OAuth button returns 503 |
| Gemini | Optional | no AI descriptions or risk scores |

## 9. Testing

| Suite | Command | Count | Notes |
|---|---|---|---|
| Server unit and property | `npm test --prefix server` | 36 | money parsing, fee splitting (fast-check), logger redaction and delivery, validation, uploads |
| Server integration, concurrency, fault, architecture | `npm run test:int --prefix server` | 128 | real Express app and MongoDB **replica set** in memory; fake Razorpay with real HMACs; child-process boot tests |
| Client | `npm test --prefix client` | 21 | Vitest + Testing Library + MSW (auth flow, payment outcome, single-flight refresh, order actions, wallet, admin, countdown) |
| Browser end-to-end | `npm run test:e2e` | 6 | real Chrome + production client build + real API ([details](#e2e)) |

**Integration tests** cover every escrow transition, the payment, refund and payout lifecycles,
webhooks, migrations and reconciliation. Five files of regression tests (`qa.*.test.js`) reproduce each
defect fixed in the QA pass.

**Concurrency tests** (`tests/concurrency`) fire competing requests and assert one winner and an
unchanged ledger. Scenarios:

- double confirm
- confirm against dispute
- auto-release against dispute
- cancel against capture
- release against refund
- two refund decisions
- duplicate capture webhooks with several workers
- concurrent payout completions
- payout overdraft
- duplicate outbox dispatch
- concurrent refund submissions
- concurrent reservations

**Fault tests** (`tests/fault`) inject a failure mid-transaction and assert full rollback.

**Security tests** (`qa.security.test.js`) cover:

- IDOR and role matrix
- banned and revoked sessions
- NoSQL operators, prototype pollution and mass assignment
- malformed JSON and IDs, with no stack traces in responses
- forged webhook signature
- spoofed upload

<a id="e2e"></a>
**End-to-end** (`e2e/workflows.e2e.mjs`) runs against `server/tests/e2e/e2e-server.mjs`: an in-memory
replica set, the fake gateway and captured OTP emails. The workflows:

- register buyer and seller with OTP
- create listings
- order and pay (Checkout stubbed, real `/payments/verify`)
- mark delivered and confirm, with the exact fee arithmetic checked
- request a payout, then approve and complete it as admin
- dispute, resolve for the buyer, gateway refund, refund settled by a signed webhook
- reconciliation passes and no page throws

**Results, verified on a clean install.** 191 automated tests: 164 server, 21 client and 6 E2E. All
pass, and the server and client linters report no warnings or errors. The full breakdown is in
`report.docx`.

## 10. Performance metrics

All numbers were measured, not estimated.

**Environment:** a 2 vCPU Linux sandbox, Node 22.23. MongoDB 7.0 ran on the same machine.

| Metric | Value | How it was measured |
|---|---|---|
| Client production build | 55 JS chunks, 786.8 kB total, 254.6 kB gzip (level 9); main chunk 441.3 kB / 142.1 kB gzip; CSS 35.8 kB / 6.9 kB gzip; `dist/` 824 kB | `vite build` output plus gzip of each file |
| Home page, cold cache | 11 JS files, 152.6 KB JS transferred (172.9 KB total); FCP 504 ms; DOMContentLoaded 468 ms | median of 7 cold Chrome loads of the preview build on localhost (no throttling) |
| Client build time | about 1 s | `vite build` |
| Create order (reserve + transaction) | median 12 ms | 40 sequential API calls |
| Verify payment (HMAC + gateway fetch + funding transaction) | median 12 ms, max 61 ms | 40 sequential calls (fake gateway, so no network time) |

**Load tests:** autocannon, 20 connections, 10 s per scenario.

**Seeded data:**

- 300 listings
- 40 paid orders
- 200 chat messages

**Infrastructure:**

- in-memory MongoDB replica set
- real Redis

| Scenario | Requests/s | p50 | p97.5 | p99 | Errors |
|---|---|---|---|---|---|
| `GET /health` | 4 869 | 3 ms | 9 ms | 11 ms | 0 |
| `GET /api/products` (catalog page) | 3 007 | 5 ms | 12 ms | 15 ms | 0 |
| `GET /api/products?search=laptop` | 2 935 | 5 ms | 10 ms | 13 ms | 0 |
| `GET /api/products/:id` (also increments views) | 719 | 26 ms | 45 ms | 49 ms | 0 |
| `GET /api/orders/my` (20 orders, populated) | 392 | 49 ms | 78 ms | 103 ms | 0 |
| `GET /api/payments/wallet` | 791 | 24 ms | 40 ms | 47 ms | 0 |
| `GET /api/chats/:id/messages` | 418 | 49 ms | 66 ms | 75 ms | 0 |
| `GET /api/admin/stats` | 520 | 35 ms | 65 ms | 74 ms | 0 |

**Memory (API process RSS):**

- at start: 127 MB
- right after the load runs: 437 MB
- after idling: 175 MB, so no leak

**Database.** `explain()` on the seeded data shows index scans that examine exactly the documents
returned. This holds for order history, chat messages and the catalog.

**Optimisation made.** Account-balance aggregations used to unwind the *entire* journal. They now
filter on the indexed `postings.accountKey` first. On a 20 200-entry journal, the median query time
dropped from 20.2 ms to 1.0 ms with identical results. `GET /api/admin/stats`, which uses one of these
aggregations, went from 357 to 520 requests/s between the run before and the run after the change. Other
scenarios moved by up to about ±20 % between those two runs, so treat that endpoint figure as
indicative; the 20× query-level result is the controlled measurement.

**Test execution time.**

- server unit: about 1 s
- server integration: about 3 min (each file starts its own replica set)
- client: about 8 s
- E2E: about 26 s, including the build
- clean `npm install`: about 16 s

Reproduce with `npm run perf` (instructions at the top of `perf/load.mjs`).

## 11. Project status

**Verified.** Everything in §2 works end to end on a clean install. This includes:

- registration and OTP
- listings and orders
- payment verification against the gateway contract
- escrow release with exact fees
- payouts
- disputes and refunds settled by signed webhooks
- reconciliation
- Redis-down operation
- standalone worker recovery when Redis returns

**Deployment readiness.** The application validates its production configuration and refuses to start
with missing secrets or a non-replica-set database. It has health endpoints (`/health/live`,
`/health/ready`), shuts down gracefully, and CI runs lint, tests, build and E2E.

**Known limitations.**

- **Live Razorpay, SMTP, Cloudinary, OAuth and Gemini were not exercised.** No credentials were
  available. These integrations are implemented against the providers' documented APIs and tested with
  contract-faithful fakes.
- **Payouts to sellers are manual.** An admin makes the bank transfer and records the UTR; there is no
  RazorpayX automation. Refunds are full-amount only.
- **Dispute evidence is the written description plus the chat history.** File attachments are not
  supported.
- **In-app notifications are real-time only.** They are not stored, so a user who is offline sees the
  updated state, not a notification history.
- **Socket.IO runs on a single instance.** Scaling the API horizontally needs sticky sessions or the
  Socket.IO Redis adapter.
- **The chat list is sorted by recent activity, but paginated by id.** When paging through many
  chats, pages can overlap.

**Operational constraints.**

- Run exactly one worker with `RUN_SWEEPERS=true`: either the embedded worker or one standalone worker.
- Keep `FINANCIAL_MAINTENANCE=true` on all processes while migrations run.

## 12. Project structure

```
EscrowX/
├── package.json             root scripts (install, dev, build, test, lint, e2e, perf)
├── .env.example             every environment variable, documented
├── scripts/install-apps.mjs installs server/ and client/ after `npm install`
├── e2e/                     browser workflows + runner
├── perf/                    seeded load test
├── .github/workflows/ci.yml lint, tests, build, E2E
├── server/
│   ├── src/
│   │   ├── app.js, server.js, worker.js
│   │   ├── config/          env validation, db, redis, passport, business rules
│   │   ├── routes/ → controllers/ → services/   (thin controllers, domain services)
│   │   ├── models/          Mongoose schemas
│   │   ├── jobs/            outbox dispatcher, sweepers, Bull consumers
│   │   ├── middlewares/     auth, csrf, validation, rate limits, maintenance, errors
│   │   ├── validators/      Zod schemas
│   │   ├── sockets/         Socket.IO auth and rooms
│   │   └── utils/           money, crypto, logger, email, upload
│   ├── scripts/             migrations (M-00…M-14), dev-db, import check, explain
│   └── tests/               unit, property, integration, concurrency, fault, arch, e2e harness
└── client/
    └── src/
        ├── api/             axios client, endpoints, query keys
        ├── store/           Redux session + UI slices
        ├── features/        auth bootstrap, payments, order actions
        ├── components/      layout, orders, finance, common (ErrorBoundary)
        ├── pages/           buyer, seller, admin, auth
        └── realtime/        Socket.IO client
```

## 13. Deployment

**API and worker** (Render, Railway, Fly or any Node host).

- **Build:** `cd server && npm ci --omit=dev`
- **Start:** `npm start`.
- **Environment:** `NODE_ENV=production`, `TRUST_PROXY=1`, and all secrets.
- **Reverse proxy:** `COOKIE_SAMESITE=none` when the SPA and API are on different sites (HTTPS
  required).
- **Separate worker (optional):** a second service running `npm run worker`, with
  `RUN_WORKER_IN_API=false` set on the API.

**Client** (Vercel or any static host).

- **Root directory:** `client/`
- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Variables:** `VITE_API_URL` and `VITE_SOCKET_URL`.
- `client/vercel.json` already rewrites every route to the SPA.

**Razorpay.**

- **Webhook URL:** `https://<api>/api/payments/webhook`
- **Events:** `payment.authorized`, `payment.captured`, `payment.failed`, `refund.processed`,
  `refund.failed`.

**OAuth callbacks:** `https://<api>/api/auth/{google|github}/callback`.

**Health checks:** `GET /health/live` for liveness, `GET /health/ready` for readiness (503 while
MongoDB is down or the process is shutting down).

## 14. Future improvements

- RazorpayX automated payouts with status webhooks.
- Partial refunds.
- Dispute evidence uploads (images, PDFs) stored in Cloudinary.
- Persistent notification inbox with read state.
- Socket.IO Redis adapter for multiple API instances.
- Keyset pagination for chats ordered by `updatedAt`.
- OpenTelemetry traces and metrics; alerting on outbox and webhook backlogs.

## 15. Interview discussion points

- **Modular monolith.** Clear domain modules in one deployable unit, and why that beats microservices at
  this scale. The worker can be split out without changing code.
- **Double-entry ledger.** Why balances are *derived*, not stored; immutable entries; corrections by
  reversal; the accounting equation as a test.
- **Financial idempotency.** Deterministic keys per money movement. Duplicate webhooks, retries and
  racing workers all collapse to one effect.
- **MongoDB transactions.** Replica-set requirement, snapshot reads and automatic retries. Why a caught
  duplicate-key error still aborts the transaction, and how checking first avoids a 120-second retry
  storm.
- **Concurrency control.** Conditional `findOneAndUpdate` on the expected state (optimistic, no locks);
  `$gte` guards on balances; write conflicts as the arbiter.
- **Durable webhook processing.** Verify the HMAC on the raw body, store before processing, claim
  atomically, back off on retry, sweeper as safety net.
- **Transactional outbox.** Never call external systems inside a transaction. "Done" means durably
  handed off.
- **Background job recovery.** Persisted deadlines and sweepers; consumers register when Redis comes
  back; inline fallback when it doesn't.
- **Auth.** In-memory access tokens, rotating hashed refresh tokens with reuse detection,
  single-flight refresh on the client, CSRF reasoning for cookie endpoints.
- **Migration safety.** Dry-run, apply and verify per step; backups; maintenance freeze; never
  fabricating opening balances; a reconciliation gate before destructive cleanup.
- **Testing strategy.** Property tests for money, concurrency tests for races, fault injection for
  rollback, child-process boot tests, real-browser E2E, and a regression test for every fixed defect.
