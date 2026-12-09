# Known Issues, Pending Decisions & Verification Limitations

This file honestly lists every unresolved item, policy decision awaiting owner sign-off, intentional architectural boundary, and environment limitation observed during implementation.

## 1. Pending Business Policy Sign-Offs (`24_DECISIONS_AND_ASSUMPTIONS.md`)
All values marked `PROPOSED` in `24_DECISIONS_AND_ASSUMPTIONS.md` were implemented cleanly behind `server/src/config/business.js` using their documented defaults so no phase stalled. Owner sign-off (or env override) is still required for:
- `DEC-01`: `SHIP_BY_DAYS=5`
- `DEC-02`: `NO_SHOW_GRACE_DAYS=3`
- `DEC-04`: Retaining buyer-initiated direct `funded -> released` (requires explicit `{ confirm: true }` dialog)
- `DEC-05`: `RESERVATION_TTL_MINUTES=30`, `MAX_PENDING_ORDERS_PER_BUYER=3`
- `DEC-06`: `PLATFORM_FEE_BPS=200` with deterministic floor rounding (`Math.floor`)
- `DEC-07` / `DEC-08` / `DEC-13`: `PAYOUT_MIN_PAISE=10000`, `PAYOUT_MAX_PAISE=20000000`, `MAX_OPEN_PAYOUTS=1`, manual admin NEFT/IMPS execution (no RazorpayX auto-payout integration in scope), seller cancel on `requested`
- `DEC-09` / `DEC-10` / `DEC-11`: Full refunds only (partial refunds deferred), legacy buyer wallet conversion to `refund_payable`, `paused` product status after buyer-favored refund
- `DEC-14` / `DEC-15` / `DEC-16`: `COOKIE_SAMESITE` split-domain mode, `FINANCIAL_MAINTENANCE` cutover window, seller cancel on `funded`

## 2. Mongoose 9 `sanitizeFilter` Deviation (Documented Engineering Decision)
- Setting global `mongoose.set('sanitizeFilter', true)` in Mongoose 9 rewrites server-authored MongoDB query operators (`$lte`, `$gte`, `$ne`, `$in`) into literal equality expressions (`{ $eq: { ... } }`), causing `CastError` on deadline queries, duplicate checks, and partial indexes.
- Global `sanitizeFilter` was therefore disabled in `server/src/app.js`; NoSQL operator injection is blocked instead at ingress via `sanitizeNoSQL` (`server/src/middlewares/validate.js`), strict Zod schemas (`req.valid` only), and Mongoose `strictQuery: 'throw'`, verified by `TC-SEC-05`.

## 3. Deferred / Scale Scope Items (`EX-046`, Phase 3 Roadmap `T9.x`)
- **Multi-instance Socket.IO horizontal scaling (`EX-046`)**: Socket.IO currently uses single-instance room state (`server/src/sockets/index.js`). Adding `@socket.io/redis-adapter` for multi-node API clusters, RazorpayX automated bank transfers (`T9.1`), and partial refunds (`T9.6`) remain Phase 3 roadmap items (`EX-046` status: `PARTIALLY FIXED` — standalone worker & API are separated and verified).

## 4. Verification Environment Limitations
- **External SaaS sandboxes / live deployment**: Automated backend tests run against `MongoMemoryReplSet` (MongoDB 6.0.19 WiredTiger), `createFakeRazorpay` deterministic gateway simulator, and fail-open Redis behavior; frontend tests run under Vitest + JSDOM + MSW.
- Live end-to-end tests against live Razorpay servers, live Gmail/SMTP, Cloudinary CDN, Google Gemini live quota, GitHub/Google OAuth cross-site browser redirects on Vercel + Render/Railway, and multi-browser Playwright visual verification were not executed because production credentials and remote hosting accounts are not present in this environment.
- **Mongoose deprecation warnings in test logs**: `Mongoose` logs warnings when `{ new: true }` is passed instead of `{ returnDocument: 'after' }` on `findOneAndUpdate` calls. Functional behavior is unaffected.
- **Production dependency advisories (`npm audit --omit=dev`)**:
  - `server/`: 16 advisories (5 moderate, 8 high, 3 critical — notably transitive `uuid` via `bull` where automatic `npm audit fix --force` proposes a breaking downgrade to `bull@1.1.3`, and `ws` via `socket.io-adapter`).
  - `client/`: 9 advisories (1 moderate, 8 high across `axios`, `react-router-dom`/`react-router`, `socket.io-parser`, `ws`, `zod`). Left at verified compatible versions pending staged dependency bump & regression testing.
