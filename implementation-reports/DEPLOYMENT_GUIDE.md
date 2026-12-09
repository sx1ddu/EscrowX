# EscrowX Production Deployment Guide

For the full deployment reference, see the repository root [DEPLOYMENT.md](../DEPLOYMENT.md).

## Runtime Topology Summary
1. **Frontend (`client/`)**: Built via `npm run build` into `client/dist/` with SPA rewrites defined in `client/vercel.json`.
2. **Backend API (`server/src/server.js`)**: Express 5 + Socket.IO API started via `npm start`. Use `RUN_WORKER_IN_API=false` when running an external worker process.
3. **Background Worker (`server/src/worker.js`)**: Independent Bull queue consumer, transactional outbox dispatcher, and scheduled MongoDB sweeper runner started via `npm run worker`.
4. **MongoDB Replica Set (Mandatory)**: Required for multi-document ACID transactions; verified automatically on startup by `server/src/config/db.js`.
5. **Redis (Optional / Fail-Open)**: Powers Bull queues and versioned catalog cache; degrades to MongoDB sweepers cleanly when unavailable.

## Verification Status in Local Environment
- Local production Vite bundle (`client/dist/`), ESLint static checks, server unit/property/integration/concurrency/fault/architecture/E2E suites, frontend Vitest/RTL/MSW suite, and `node --check` entrypoint verification have all passed.
- Live cloud deployment against external hosting accounts (Vercel, Render/Railway, MongoDB Atlas, managed Redis, live Razorpay/SMTP/Cloudinary credentials) has not been executed from this local workspace.
