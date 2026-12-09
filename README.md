# EscrowX — Trust-Ledger P2P Escrow Marketplace

EscrowX is a full-stack peer-to-peer marketplace platform designed around buyer-protected escrow custody, double-entry financial accounting, payment webhook durability, and role-governed order orchestration. Every transaction isolates buyer funds inside a transactional ledger from payment capture through confirmed delivery, dispute arbitration, refund processing, and audited seller bank payouts.

---

## Key Capabilities & Features

### Marketplace & Catalog Management
- **Verified Listings & Rich Media**: Sellers publish product listings with up to 5 images uploaded through streaming Cloudinary storage, condition tags (`new`, `like-new`, `good`, `fair`), structured location metadata, and full-text search.
- **Availability Controls**: Sellers can pause or reactivate listings (`PATCH /api/products/:id/status`) when no active escrow order holds the item; purchasing atomically claims product availability inside a database transaction so concurrent checkouts cannot oversell a listing.
- **Cursor-Paginated Discovery & Fail-Open Caching**: Public browsing supports search queries, category/condition/paise-range filters, sorting (`newest`, `price_asc`, `price_desc`), and Redis version-keyed caching (`bumpVersion`) that degrades seamlessly to direct MongoDB queries if Redis is offline.

### Protected Escrow Lifecycle (`pending` → `funded` → `delivered` → `released` / `refunded` / `cancelled`)
- **Timed Order Reservations**: Order creation locks listing availability with a configurable reservation expiry (`30` minutes default) and per-buyer concurrent pending order cap (`3` max) to prevent inventory hoarding.
- **Atomic Centralized State Machine (`E-01`–`E-14`)**: Every state transition executes inside a MongoDB replica-set transaction using conditional queries and optimistic `stateVersion` guards so duplicate releases, double refunds, or out-of-order updates cannot occur.
- **Buyer Inspection & Automated Protections**:
  - Sellers record shipment/delivery tracking (`funded -> delivered`), starting a configurable 7-day buyer inspection window (`autoReleaseAt`).
  - Buyers confirm delivery (`{ confirm: true }`) to release escrow capital to the seller, claim an automatic refund if an order passes its ship-by deadline (`5` days default) without dispatch, or open a dispute while escrow funds are frozen.
  - Background sweepers handle reservation expiry (`1m`), no-show refunds (`15m`), and due auto-releases (`5m`).

### Double-Entry Financial Core & Integer Money Math
- **Zero Floating-Point Money Arithmetic**: Monetary fields (`priceInPaise`, `amountInPaise`, `feeInPaise`, `sellerAmountInPaise`, `balanceInPaise`) are represented exclusively as exact integers in Indian paise (`1 INR = 100 paise`) with deterministic floor fee calculation (`200` bps = `2%` default).
- **Double-Entry Journal (`JournalEntry` & `LedgerAccount`)**:
  - Tracks isolated ledger accounts (`asset:platform_cash`, `liability:escrow:<orderId>`, `liability:refund_payable:<refundId>`, `liability:seller_available:<sellerId>`, `liability:seller_reserved:<sellerId>`, `revenue:platform_fees`, and `equity:opening_balance`).
  - Every financial mutation posts balanced debits and credits (`debits === credits === totalInPaise`) keyed by unique idempotency keys. Historical journal entries are immutable; adjustments use explicit compensating entries.
- **Automated Daily & On-Demand Reconciliation (`R1`–`R9`)**: Verifies global trial balance, entry-level equality, projection consistency against journal history, order escrow liabilities, refund obligations, capture completeness, and payout reserve integrity.

### Razorpay Payments, Durable Webhooks & Refunds
- **PaymentAttempt Tracking**: Checkout reuses active attempts within the reservation window without generating stale duplicate Razorpay orders, verifies checkout signatures with `crypto.timingSafeEqual`, validates payment state via Razorpay API outside database transactions, and handles asynchronous authorization (`HTTP 202`) via webhook confirmation and client polling.
- **Orphan Capture Protection**: Late captures for closed/cancelled orders automatically book an explicit `ORPHAN_CAPTURE` refund obligation rather than dropping captured funds.
- **Durable Webhook Inbox (`PaymentEvent`)**: Verifies raw-body `x-razorpay-signature` HMAC digests prior to JSON parsing, persists events before returning `200`, deduplicates repeated deliveries, and uses lease-based retries with exponential backoff.
- **Refund Obligations & Gateway Settlement (`Refund`)**: Separates refund authorization from external gateway settlement; retries failed gateway calls automatically via workers/sweepers and supports admin retry and audited manual settlement fallback.

### Seller Wallet & Manual Bank Payouts
- **Three-State Seller Balances**: Distinguishes withdrawable **Available Balance**, **Reserved for Payout**, and **In Active Escrow** earnings, backed by cursor-paginated double-entry journal statements.
- **Encrypted Bank Storage & Payout Workflow**:
  - Sellers submit withdrawals within configured limits (`₹100` min, `₹2,00,000` max, single open payout cap) using UUID `Idempotency-Key` headers and IFSC validation.
  - Account numbers are encrypted at rest with `AES-256-GCM`; seller APIs expose only masked last-4 digits, and admin bank decryption requires an explicit audited endpoint (`GET /api/admin/payouts/:id/bank-details`).
  - Supports seller cancellation on `requested` payouts, admin approval (`processing`), manual bank transfer UTR settlement (`completed`), rejection, and failure reversals back to available wallet balance.

### Disputes, Real-Time Messaging & Administration
- **Dispute Arbitration Desk**: Buyers and sellers raise structured disputes (`not_received`, `not_as_described`, `damaged`, `counterfeit`, `seller_unresponsive`, `buyer_unresponsive`, `other`), freezing escrow custody until an administrator reviews evidence and resolves explicitly for buyer refund or seller release.
- **Real-Time Chat & Event Delivery (`Socket.IO`)**: Dedicated `Message` collection with cursor pagination (`GET /api/chats/:id/messages`), room authorization (`JOIN_CHAT`, `TYPING`), per-socket token-bucket rate limiting, active token-expiration timers, and immediate disconnect upon session revocation or account ban.
- **Post-Order Reviews & Admin Operations**: Mutual post-release ratings (`buyer_to_seller` / `seller_to_buyer`), admin dashboards distinguishing settled GMV from platform revenue, user ban controls with immediate session/socket revocation, product moderation, payout/refund operational queues, ledger reconciliation triggers, and immutable `AuditLog` inspection.

### Security & Authentication Architecture
- **Session & Token Lifecycle**: Short-lived JWT access tokens kept strictly in frontend memory (never persisted to `localStorage` or OAuth query strings), paired with rotating `HttpOnly` SHA-256 refresh token families, reuse-detection family revocation, concurrent refresh locking (`409 CONCURRENT_REFRESH`), and custom header CSRF enforcement (`X-EscrowX-CSRF: 1`).
- **Account Verification & OAuth**: Peppered SHA-256 email OTP verification and password resets with 5-attempt lockout, non-enumerating responses, verified-email Google/GitHub OAuth account linking, strict Zod boundary validation, recursive NoSQL key sanitization (`sanitizeNoSQL`), Helmet security headers, and PII-redacting structured Winston logs.

---

## Technology Stack

### Backend (`server/`)
- **Runtime & Framework**: Node.js 22 LTS, Express 5, Mongoose 9 (MongoDB Replica Set required for ACID transactions)
- **Queues, Cache & Realtime**: `ioredis`, `bull`, `socket.io`
- **Payments, Media & Mail**: `razorpay`, `cloudinary`, `multer`, `nodemailer`, `passport` (Google OAuth 2.0 & GitHub)
- **Security & Validation**: `zod`, `helmet`, `cors`, `cookie-parser`, `express-rate-limit`, `bcryptjs`, `jsonwebtoken`, `winston`
- **Testing & Analysis**: Node native test runner (`node --test`), `supertest`, `fast-check`, `mongodb-memory-server`, `socket.io-client`, `eslint`, `madge`

### Frontend (`client/`)
- **Framework & Tooling**: React 19, Vite 8, React Router 7 (lazy route splitting), Tailwind CSS 3, Lucide React
- **State, Data & Forms**: Redux Toolkit (in-memory session & UI notifications), TanStack Query v5 (server cache & cursor pagination), Axios (request/response auth interceptor & single-flight refresh mutex), React Hook Form + Zod, Socket.IO Client
- **Testing**: Vitest 5, React Testing Library, User Event, MSW (Mock Service Worker), JSDOM, ESLint

---

## Project Architecture & Repository Layout

```text
EscrowX/
├── .github/workflows/ci.yml           # Continuous integration (lint, tests, production build)
├── DEPLOYMENT.md                      # Production & staging deployment guide
├── README.md                          # Project overview, setup, and architecture reference
├── client/                            # React SPA application
│   ├── src/
│   │   ├── api/                       # Axios instance w/ refresh mutex, endpoints, queryKeys
│   │   ├── components/
│   │   │   ├── auth/                  # ProtectedRoute, RoleRoute guards
│   │   │   ├── common/                # EscrowBadge, Modal, ProductCard, NotificationBell, Loader
│   │   │   ├── finance/               # MoneyDisplay, MoneyInput (integer paise helpers)
│   │   │   ├── layout/                # MainLayout, DashboardLayout, Navbar, Sidebar, Footer
│   │   │   ├── orders/                # OrderActionsPanel, OrderTimeline, DeadlineCountdown
│   │   │   └── ui/                    # PaginationBar
│   │   ├── features/
│   │   │   ├── auth/                  # AuthBootstrap session restorer & flow tests
│   │   │   ├── orders/                # Role/state action rules & mutations
│   │   │   └── payments/              # Razorpay loader & checkout + 202 polling hook
│   │   ├── pages/
│   │   │   ├── auth/                  # Login, Register, VerifyOTP, Forgot/ResetPassword, OAuthCallback
│   │   │   ├── buyer/                 # Home, Product, Orders, OrderDetail, Refunds, Chat, Profile
│   │   │   ├── seller/                # SellerDashboard, CreateProduct, MyListings, SellerOrders, Wallet
│   │   │   └── admin/                 # AdminDashboard, Users, Products, Disputes, Payouts, Refunds, Reconciliation, AuditLog
│   │   ├── realtime/                  # Socket.IO client & React Query cache invalidation
│   │   ├── store/                     # Redux store (session & ui slices)
│   │   └── test/                      # Vitest setup, MSW server & handlers, test utilities
│   ├── vercel.json                    # SPA rewrite rules for static hosting
│   └── vite.config.js                 # Vite & Vitest JSDOM configuration
├── server/                            # Express modular-monolith API & standalone worker
│   ├── scripts/
│   │   ├── migrations/                # Idempotent M-00..M-14 schema/ledger migration CLI (dry-run/apply/verify)
│   │   └── explain-queries.js         # Query index plan verification utility
│   ├── src/
│   │   ├── config/                    # Env schema validation, MongoDB replica-set boot check, Redis, Passport, Razorpay, Business policy defaults
│   │   ├── controllers/               # Thin HTTP controllers
│   │   ├── db/                        # Replica-set transaction runner (`runInTransaction`)
│   │   ├── jobs/                      # Bull queues, transactional outbox dispatcher, scheduled sweepers
│   │   ├── middlewares/               # Auth, RBAC, Zod validation, maintenance mode, rate limiters, requestId, error handler
│   │   ├── models/                    # 17 Mongoose domain & ledger models
│   │   ├── routes/                    # Auth, Users, Products, Orders, Payments, Chats, Disputes, Reviews, Admin
│   │   ├── services/                  # Financial core, escrow state machine, payments, webhooks, refunds, payouts, disputes, reconciliation
│   │   ├── sockets/                   # Authenticated Socket.IO event handlers & rate limiter
│   │   ├── utils/                     # Integer paise utilities, AES-256-GCM crypto, JWT, email, logger, errors
│   │   ├── validators/                # Strict Zod input/query/header validation schemas
│   │   ├── app.js                     # Express application factory & health/readiness endpoints
│   │   ├── server.js                  # HTTP/Socket API entrypoint with graceful connection drain
│   │   └── worker.js                  # Standalone worker process entrypoint
│   └── tests/                         # Unit, property (fast-check), integration, concurrency, fault, arch, E2E suites
└── docs/                              # Architecture notes, API contracts, operational runbooks & testing guides
```

### Request & Data Consistency Flow
1. **HTTP Layer**: `Route -> Authentication/Authorization -> Zod Validation (req.valid) -> Controller -> Domain Service -> Model`.
2. **ACID Boundaries**: Financial operations run inside `runInTransaction` updating business state, double-entry `JournalEntry`, `LedgerAccount` balances, `OutboxEvent`, and `AuditLog` atomically.
3. **Post-Commit Side Effects**: External provider API calls (Razorpay) execute outside database transactions; emails, Socket.IO broadcasts, and queued follow-up tasks write to `OutboxEvent` inside transactions and dispatch reliably via the outbox dispatcher and MongoDB recovery sweepers.

---

## Getting Started (Local Development)

### Prerequisites
- **Node.js**: v22 LTS (`npm` v10+)
- **MongoDB**: v6.0+ or v7.0+ running as a **Replica Set** (`--replSet rs0` is mandatory for multi-document ACID transactions)
- **Redis**: v7+ (optional for development; provides Bull delayed queues and catalog cache while degrading gracefully to MongoDB sweepers if unavailable)

### 1. Start Backing Services (Docker Compose)
```bash
cd server
docker compose -f docker-compose.dev.yml up -d
```
This starts a single-node initialized MongoDB 7 replica set (`localhost:27017`, `rs0`) and Redis (`localhost:6379`).

### 2. Configure & Start the Backend API and Worker
```bash
cd server
npm install
cp .env.example .env
# Populate .env secrets and service credentials (see DEPLOYMENT.md for all variables)

# Option A: Development server (API + embedded background workers when RUN_WORKER_IN_API=true)
npm run dev

# Option B: Separate API & standalone worker processes
# Set RUN_WORKER_IN_API=false in server/.env, then run in two terminals:
npm start
npm run worker
```
Check server readiness at `GET http://localhost:5000/health/ready` (`200 OK` when MongoDB replica set is reachable).

### 3. Configure & Start the Frontend Client
```bash
cd client
npm install
cp .env.example .env
# Set VITE_API_URL=http://localhost:5000/api, VITE_SOCKET_URL=http://localhost:5000, VITE_RAZORPAY_KEY_ID

npm run dev
```
The application runs at `http://localhost:5173`.

---

## Testing, Linting & Verification

### Backend (`server/`)
```bash
cd server
npm run lint         # ESLint static checks across src, scripts, and tests
npm run test         # Unit & fast-check property tests
npm run test:int     # Integration, concurrency races, transaction fault injection, architecture invariants & E2E workflows
npm run test:all     # Runs lint-clean unit, property, integration, concurrency, fault, arch, and E2E suites
```

### Frontend (`client/`)
```bash
cd client
npm run lint         # ESLint static analysis
npm test             # Vitest + React Testing Library + MSW test suite
npm run build        # Production Vite bundle build into client/dist/
```

---

## Health Checks & Operational Endpoints
- `GET /health` and `GET /health/live` — Lightweight process liveness check (`200 OK`).
- `GET /health/ready` — Verifies MongoDB replica-set connectivity (`200 OK` if MongoDB is up and not draining; `503` if MongoDB is down or process is draining on `SIGTERM`/`SIGINT`). Reports Redis as `up` or `degraded`.
- `POST /api/admin/reconciliation` / `GET /api/admin/reconciliation` — Admin-only on-demand ledger invariant verification (`R1`–`R9`).
