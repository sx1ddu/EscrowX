# Database Migration Report (`M-00` through `M-14`)

## 1. Migration Suite Overview
All legacy-to-v2 schema, ledger, security, and contract migrations live under `server/scripts/migrations/` and are executed through `server/scripts/migrations/run.js`.

| Script | Responsibility |
|---|---|
| `M-00` | Preconditions check: verifies `FINANCIAL_MAINTENANCE=true`, creates migration checkpoint/backup metadata, scans for legacy ambiguities. |
| `M-01` | Migrates `Product.price` (rupees) -> `priceInPaise` (integer paise), flags negative/non-finite prices for manual review. |
| `M-02` | Migrates `Order` monetary fields (`amountInPaise`, `feeInPaise`, `sellerAmountInPaise`, `feeBps`, `stateVersion`, delivery/deadline fields). |
| `M-03` | Migrates legacy disputes (`reason` enum normalization + `legacyReason` preservation). |
| `M-04` | Extracts embedded `Chat.messages[]` into standalone paginated `Message` documents and computes `participantsKey` (merging duplicate threads safely). |
| `M-05` | Converts legacy user refresh tokens/OTPs, normalizes structured user fields, encrypts plaintext `Payout` bank details via `AES-256-GCM`, and creates `LegacyTransaction` archival records. |
| `M-05b` | Reconciles `User.wallet.balance` vs open payouts/orders into manual review items (`DEC-10`) for legacy buyer balances and ambiguous seller balances. |
| `M-06` | Seeds `LedgerAccount` & `JournalEntry` opening balances (`OPENING_BALANCE`) from verified seller wallets and open escrows, guaranteeing balanced debits/credits. |
| `M-07` | Converts eligible v1 buyer dispute wallet balances / unlinked refunds into explicit tracked `Refund` liabilities (`liability:refund_payable`). |
| `M-08` | Links historical captured orders to `PaymentAttempt` records and reconciles capture evidence (`R7`). |
| `M-09` | Synchronizes `Product.status` (`active`/`sold`/`paused`/`deleted`) with current `Order.escrowStatus`. |
| `M-10` | Ensures idempotent uniqueness and indexes across `LedgerAccount`, `JournalEntry`, `PaymentEvent`, `OutboxEvent`, `Message`. |
| `M-11` | Runs ledger invariant verification (`R1`–`R9` via `reconciliation.service.js`). |
| `M-12` | Records cutover completion checkpoint. |
| `M-13` | Flushes Redis catalog version/cache safely (500ms fail-open timeout when Redis is offline). |
| `M-14` | Final contract validation and cleanup of deprecated v1 legacy fields after verification. |

## 2. Automated Fixture Verification (`migrations.test.js`)
Executed on seeded v1 fixture inside MongoDB WiredTiger replica set (`TC-MIG-01..14`):
- **Dry-run mode (`dry-run`)**: Verified non-mutating scan identifies bad product pricing, legacy buyer wallet obligations, embedded chat messages, plaintext bank numbers, and outputs manual reconciliation checklists without modifying DB state.
- **Apply mode (`apply`)**: Verified transactional/idempotent execution across `M-00`..`M-13`, bank detail AES-256-GCM encryption/decryption round-trip, embedded chat extraction into `Message`, legacy opening balance journal creation, and idempotent second `apply` re-run producing zero duplicate entries.
- **Verify mode (`verify`) + Reconciliation**: Verified `R1` (Trial Balance), `R2` (Entries Balanced), `R3` (Projections), `R4` (Order Escrow Balances), `R5` (Refund Payable), `R6` (Accounting Equation), `R7` (Captures Accounted), and `R9` (Payout Reserves) pass cleanly, followed by `M-14` contract cleanup.

## 3. Manual Review & Safety Policy (`DEC-10`, `DEC-15`)
- **Non-fabrication rule**: Ambiguous legacy balances (such as buyer-role legacy wallet credits from v1 dispute auto-credits or unlinked legacy transactions) are never silently erased or auto-credited as merchant revenue; `M-05b` and `run.js` emit a structured Markdown Manual Reconciliation Checklist containing `type`, `id`, `issue`, `observedValues`, `defaultAction`, and `decisionNeeded`.
- **Production cutover prerequisite**: Do NOT execute `--mode=apply` against a live production cluster while v1 API/worker instances remain connected. Follow the cutover sequence below.

## 4. Production Cutover Commands
```bash
# 1. Stop v1 API & worker processes; set FINANCIAL_MAINTENANCE=true
cd server
# 2. Take a full mongodump snapshot first
mongodump --uri="$MONGO_URI" --archive=pre-v2-backup.archive --gzip
# 3. Run read-only analysis
FINANCIAL_MAINTENANCE=true npm run migrate:db -- --mode=dry-run
# 4. Review generated manual checklist (resolve ambiguous records first if flagged)
# 5. Apply migrations
FINANCIAL_MAINTENANCE=true npm run migrate:db -- --mode=apply --i-understand-the-risks
# 6. Verify all invariants & ledger reconciliation
FINANCIAL_MAINTENANCE=true npm run migrate:db -- --mode=verify
# 7. Deploy v2 API & worker, confirm /health/ready = 200, then unset FINANCIAL_MAINTENANCE
```
