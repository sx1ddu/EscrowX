# Implementation Summary — EscrowX Engineering Redesign

## 1. Executive Summary
The EscrowX application has been systematically re-engineered across Phases 0–8 in strict accordance with `PH.2 - EscrowX - Engineering Redesign/` and ADRs `ADR-001` through `ADR-017`. The project remains a cleanly modularized MERN monolith (`server/` Node 22 + Express 5 + Mongoose 9, `client/` React 19 + Vite + Redux Toolkit + TanStack Query), upgraded with an ACID double-entry ledger, integer-paise financial math, centralized state transitions, durable webhook/outbox processing, hardened session/authentication controls, and full automated test coverage.

## 2. Architecture Changes
- **App / Worker Separation (`server/src/app.js`, `server/src/server.js`, `server/src/worker.js`)**: Express configuration and middleware are isolated from HTTP listener boot so Supertest integration suites and standalone worker processes can import services cleanly without side effects. Both single-process (`RUN_WORKER_IN_API=true`) and split API/Worker modes (`npm run start` vs `npm run worker`) are supported.
- **Layer Enforcement**: `Route -> Protect/Authorize -> Zod Validate -> Thin Controller -> Domain Service -> Model`. Architecture invariant tests verify zero Mongoose model imports inside `server/src/controllers/`, zero circular dependencies via `madge`, single-writer enforcement on `Order.escrowStatus` and ledger postings, and uniform Zod validation across parameterized and input routes.
- **Configuration & Fail-Open Caching (`server/src/config/env.js`, `redis.js`, `business.js`)**: Environment variables are Zod-validated once at startup with production secret strength checks. Redis operates strictly fail-open for catalog search cache and Bull queues while MongoDB acts as the durable fallback source of truth via sweeper loops.

## 3. Financial Architecture
- **Integer Paise (`server/src/utils/money.js`, `client/src/utils/money.js`)**: All product prices, order amounts, platform fees (200 bps = 2%, deterministic floor rounding), wallet balances, payouts, and refunds use exact integers (`*InPaise`). Schema validation rejects mismatched fee splits (`amountInPaise === feeInPaise + sellerAmountInPaise`).
- **Double-Entry Journal (`JournalEntry`, `LedgerAccount`, `ledger.service.js`, `ledgerAccounts.js`)**:
  - Every monetary movement posts balanced debit/credit entries (`debits === credits`) under a unique `idempotencyKey`.
  - Wallet balances (`liability:seller_available:<sellerId>`, `liability:seller_reserved:<sellerId>`) are immutable projections updated strictly by `postJournalEntry` inside MongoDB replica-set multi-document transactions.
  - Historical posted entries are never mutated; adjustments use explicit compensating reversal/correction entries (`POST /api/admin/ledger/corrections`).
- **Centralized Escrow State Machine (`escrowStateMachine.js`, `escrowTransition.js`)**: All 14 transitions (`E-01`..`E-14`) execute through atomic optimistic locking (`expectedFrom`, `stateVersion`) inside `runInTransaction`, writing `Order`, `Product`, `JournalEntry`, `OutboxEvent`, and `AuditLog` together while performing zero external API/email/socket calls inside DB transactions.
- **Payments, Webhooks, Refunds, Disputes & Payouts**:
  - `PaymentAttempt` enforces partial unique active attempts per order; checkout signature verification uses `crypto.timingSafeEqual` and live `razorpay.payments.fetch` outside transactions, returning HTTP `202` when capture is still pending.
  - `PaymentEvent` acts as a durable raw-body HMAC-verified webhook inbox with deduplication, lease claiming, retry backoff, and delayed post-commit processing.
  - `Refund` decouples financial obligation (`REFUND_DECISION`) from external gateway settlement (`REFUND_SETTLED`) with idempotent lookup-before-create and manual settlement recovery.
  - `Dispute` arbitration separates advisory async Gemini scoring from strictly admin-authorized financial outcomes.
  - `Payout` encrypts bank account numbers (`AES-256-GCM`), enforces `Idempotency-Key` + request hash deduplication, moves balances `available <-> reserved`, supports seller cancellation on `requested`, and logs admin bank-detail decryption to `AuditLog`.

## 4. Security & Operational Improvements
- **Authentication & Session Hygiene**: Access tokens stay exclusively in Redux memory (`client/src/store/slices/session.slice.js`); refresh tokens store SHA-256 hashes in token families with rotation, reuse family revocation, concurrent refresh `409` protection, `X-EscrowX-CSRF` header verification, and cookie-based OAuth callbacks with verified-email linking checks.
- **Access & Input Hardening**: Unauthenticated escrow auto-release route removed; OTPs hashed with pepper and rate/attempt limited (5 attempts); bank data encrypted at rest; NoSQL sanitizer + strict Zod validation; redacting Winston structured logger; banned users terminated immediately across HTTP (`optionalAuth` & `protect`) and Socket.IO (`ACCOUNT_BANNED`, `TOKEN_EXPIRED`, `SESSION_REVOKED`, per-socket token bucket rate limiter).
- **Graceful Lifecycle**: `/health/live` and `/health/ready` probes, `FINANCIAL_MAINTENANCE` / `PAYOUTS_ENABLED` switches, `SIGTERM`/`SIGINT` HTTP/Socket drain returning `503` readiness during shutdown.

## 5. Frontend Integration (`client/`)
- **State & Networking**: Deprecated v1 Axios/Redux slices/hooks removed. Centralized `client/src/api/client.js` implements a single-flight refresh mutex (`configureApiAuth`); TanStack Query (`queryKeys.js`, `queryClient.js`) owns server data caching and cursor pagination; `realtime/socketClient.js` connects authenticated sockets with reactive ref token refresh and cache invalidation.
- **Updated & New Screens**: Lazy-loaded route bundles (`index` main chunk 337.63 kB <= 400 kB cap), `MoneyDisplay` / `MoneyInput`, `OrderActionsPanel` (role- and state-guarded), `OrderTimeline`, `DeadlineCountdown`, buyer `RefundsPage`, seller `WalletPage` (showing Available / Reserved / In-Escrow projections + journal statement + `Idempotency-Key` payouts), and admin consoles (`AdminPayouts`, `AdminRefunds`, `AdminReconciliation`, `AdminAuditLog`).

## 6. Deployment & Migration Preparation
- Database migration runner `server/scripts/migrations/run.js` implements `M-00` through `M-14` with `--mode=dry-run`, `--mode=apply --i-understand-the-risks`, `--mode=verify`, checkpoints, legacy collection preservation (`LegacyTransaction`), and manual reconciliation checklists.
- GitHub Actions CI workflow (`.github/workflows/ci.yml`), updated `.env.example` templates, and architecture/API/operations docs added.
