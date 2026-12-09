# Test Execution Report

All results below were recorded directly after the final source code edits against real local execution tools (MongoDB 6.0.19 WiredTiger `MongoMemoryReplSet`, Vite/Vitest/JSDOM/MSW, ESLint).

## 1. Command Execution Summary

| Scope | Command | Result | Counts / Metrics |
|---|---|---|---|
| Server Lint | `cd server && npm.cmd run lint` | PASS | 0 errors, 0 warnings (`eslint src scripts tests`) |
| Server Unit & Property | `cd server && npm.cmd run test` | PASS | 34 passed, 0 failed, 0 skipped across 10 suites (`4818ms`) |
| Server Integration / Concurrency / Fault / Arch / E2E | `cd server && npm.cmd run test:int` | PASS | 85 passed, 0 failed, 0 skipped across 32 suites (`695034ms`) |
| Client Lint | `cd client && npm.cmd run lint` | PASS | 0 errors, 0 warnings (`eslint .`) |
| Client Unit & Component (Vitest + RTL + MSW) | `cd client && npm.cmd test` | PASS | 14 passed, 0 failed, 0 skipped across 6 test files (`60.11s`) |
| Client Production Build | `cd client && npm.cmd run build` | PASS | Built in `29.54s`; entry `index-CpIEhSaS.js` = `337.63 kB` (`106.32 kB` gzip) |
| Server Dependency Audit | `cd server && npm.cmd audit --omit=dev` |WARN | 16 advisories (5 moderate, 8 high, 3 critical) |
| Client Dependency Audit | `cd client && npm.cmd audit --omit=dev` | WARN | 9 advisories (1 moderate, 8 high) |

**Total Automated Tests Executed**: **133 passed, 0 failed, 0 skipped** (119 server + 14 client).

## 2. Coverage Breakdown by Domain
- **Unit & Property (`server/tests/*.test.js`, `tests/unit/*.test.js`, `tests/property/*.test.js` — 34 tests)**:
  - Auth OTP/bcrypt/JWT utilities, escrow state machine transition table (`E-01`..`E-14`), integer paise validation/formatting/floor fees (`TC-MONEY-01/02`), `fast-check` fee conservation (`TC-PROP-04`), state-machine terminal & trial-balance conservation across multi-order sequences (`TC-PROP-01..03`), `AppError` taxonomy (`TC-SEC-06`), redacting Winston logger (`TC-LOG-01`), Cloudinary buffer upload & rollback cleanup (`TC-CAT-01`), Zod strict validation & `sanitizeNoSQL` (`TC-SEC-05`).
- **Architecture & Static Invariants (`server/tests/arch/*.test.js`)**:
  - `TC-ARCH-01`: Single-writer guard verifying only `escrowTransition.js` mutates `Order.escrowStatus` and only `ledger.service.js`/`reconciliation.service.js` write `balanceInPaise`.
  - `TC-ARCH-02`: 0 Mongoose model imports and 0 `express-async-handler` references in controllers.
  - `TC-ARCH-03`: 0 circular dependencies via `madge`.
  - `TC-ARCH-04` / `TC-ARCH-05`: Route auth middleware & Zod `validate` coverage across routes.
  - `AC-T2.1-4` / `AC-T2.3-4`: No raw `* 100` or `/ 100` monetary math outside `utils/money.js`, no direct email/notification bypasses.
- **Concurrency & Fault Injection (`tests/concurrency/escrow.races.test.js`, `tests/fault/escrow.fault.test.js`, `payment.test.js`, `payout.test.js`, `auth.tokens.test.js`)**:
  - Verified simultaneous releases, release vs refund races, duplicate checkout `create-order`, duplicate/concurrent capture vs cancel races (50 iterations), simultaneous payout requests, concurrent dispute resolutions, concurrent refresh-token rotations (`409 CONCURRENT_REFRESH`), and WiredTiger transaction rollbacks (`TC-FAULT-01..06`).
- **End-to-End Business Workflows (`tests/integration/e2e.workflows.test.js`)**:
  - Workflow 1 & 3: Order creation -> Razorpay capture + checkout verify -> delivery -> buyer confirmation -> seller wallet projection -> payout request (`Idempotency-Key`) -> admin bank decryption audit + approval + UTR completion -> `R1`–`R9` reconciliation pass.
  - Workflow 2: Order funding -> dispute creation -> admin start review & resolve for buyer -> `RefundService` gateway execution & settlement -> buyer refunds view -> `R1`–`R9` reconciliation pass.
- **Migrations (`tests/integration/migrations.test.js`)**:
  - Verified `M-00`..`M-14` dry-run, apply, idempotent re-run, verify mode, AES-256-GCM bank detail round-trip, and full ledger reconciliation `R1`–`R9`.
- **Frontend (`client/src/**/*.test.*`)**:
  - `money.test.js`, `orderActions.test.js`, `authFlow.test.jsx` (`LoginPage` memory token, cookie `OAuthCallback`, `ProtectedRoute`/`RoleRoute`), `OrderActionsPanel.test.jsx`, `WalletPage.test.jsx` (ledger projections & `Idempotency-Key` payout), `AdminOperations.test.jsx` (GMV vs fees, `R1`–`R9` recon).

## 3. Limitations
- Backend gateway/email integrations execute against `createFakeRazorpay` and mocked queues/transport in local automated runs rather than live Razorpay/SMTP/Cloudinary credentials.
- Redis integration degrades fail-open during offline Redis runs (`health.test.js` verifies degraded readiness without failing HTTP/database correctness). Live Redis cluster/Bull multi-worker integration and live browser E2E against deployed Vercel/Render endpoints were not run.
