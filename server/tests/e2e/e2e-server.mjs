/**
 * End-to-end test API — NOT for production use.
 *
 * Boots the real EscrowX API (Express app, Socket.IO, outbox dispatcher, Bull
 * consumers if Redis is up, sweepers) against an in-memory MongoDB replica set,
 * with two test doubles that make browser tests possible without real accounts:
 *
 *  - Razorpay: the deterministic fake gateway used by the integration tests
 *    (tests/helpers/fakeRazorpay.js). Signatures are real HMACs with test secrets.
 *  - Email: OTP codes are captured in memory instead of sent.
 *
 * Test-only routes (mounted through createApp's mountTestRoutes hook):
 *   GET  /__e2e/otp?email=...          → last OTP sent to that address
 *   POST /__e2e/pay { razorpayOrderId } → simulates the buyer completing
 *        Razorpay Checkout and returns the signed handler response
 *   POST /__e2e/webhook { event, payload } → signs and delivers a webhook
 *   POST /__e2e/admin { email, password } → creates a verified admin account
 *
 * Env: E2E_API_PORT (default 5055), E2E_CLIENT_URL (default http://localhost:4174)
 */
import http from 'node:http';
import express from 'express';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const port = Number(process.env.E2E_API_PORT || 5055);
process.env.NODE_ENV = 'development';
process.env.CLIENT_URL = process.env.E2E_CLIENT_URL || 'http://localhost:4174';
process.env.SERVER_URL = `http://localhost:${port}`;
process.env.RAZORPAY_KEY_ID = 'rzp_test_e2e';
process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_1234567890';
process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_webhook_secret_1234567890';
process.env.PAYOUTS_ENABLED = 'true';
process.env.FINANCIAL_MAINTENANCE = 'false';
process.env.REDIS_URL = process.env.E2E_REDIS_URL || 'redis://127.0.0.1:1';
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'warn';
// Every simulated user shares 127.0.0.1, so the per-IP limits are raised here.
process.env.RATE_LIMIT_AUTH_MAX ||= '1000';
process.env.RATE_LIMIT_GLOBAL_MAX ||= '100000';
process.env.RATE_LIMIT_PAYMENT_MAX ||= '1000';
for (const k of ['SMTP_HOST', 'CLOUDINARY_CLOUD_NAME', 'GEMINI_API_KEY']) delete process.env[k];

const replSet = await MongoMemoryReplSet.create({
  binary: { version: process.env.MONGOMS_VERSION || '7.0.14' },
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
process.env.MONGO_URI = replSet.getUri();

await import('../../src/config/loadEnv.js');
const { createApp } = await import('../../src/app.js');
const { connectDB } = await import('../../src/config/db.js');
const { connectRedis } = await import('../../src/config/redis.js');
const { initSocket } = await import('../../src/sockets/index.js');
const { startWorkers } = await import('../../src/worker.js');
const { setRazorpayGateway } = await import('../../src/services/razorpayGateway.js');
const { setEmailSender } = await import('../../src/utils/email.js');
const { createFakeRazorpay } = await import('../helpers/fakeRazorpay.js');
const { default: User } = await import('../../src/models/user.model.js');

await connectDB({ uri: process.env.MONGO_URI, dbName: 'escrowx_e2e' });
connectRedis(process.env.REDIS_URL);

const rzp = createFakeRazorpay();
setRazorpayGateway(rzp);
const lastOtp = new Map();
setEmailSender(async ({ to, template, data }) => {
  if (template === 'otp') lastOtp.set(String(to).toLowerCase(), String(data));
});

let app;
function mountTestRoutes(a) {
  const r = express.Router();
  r.use(express.json());
  r.get('/otp', (req, res) => {
    const code = lastOtp.get(String(req.query.email || '').toLowerCase());
    return code ? res.json({ code }) : res.status(404).json({ error: 'no otp' });
  });
  r.post('/pay', (req, res) => {
    const { razorpayOrderId, status = 'captured' } = req.body || {};
    const payment = rzp.simulateCapture(razorpayOrderId, { status });
    res.json({
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: payment.id,
      razorpay_signature: rzp.signCheckout({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: payment.id,
      }),
    });
  });
  r.post('/webhook', async (req, res) => {
    const raw = JSON.stringify(req.body);
    const out = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', rzp.signWebhook(Buffer.from(raw)))
      .send(raw);
    res.status(out.status).json(out.body);
  });
  r.post('/refunds/settle-all', async (_req, res) => {
    // Simulates Razorpay finishing every pending refund and notifying us.
    const settled = [];
    for (const refund of rzp.refundsById.values()) {
      if (refund.status === 'processed') continue;
      refund.status = 'processed';
      const raw = JSON.stringify({ event: 'refund.processed', payload: { refund: { entity: { ...refund } } }, created_at: Date.now() });
      await request(app)
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Razorpay-Event-Id', `evt_${refund.id}`)
        .set('X-Razorpay-Signature', rzp.signWebhook(Buffer.from(raw)))
        .send(raw);
      settled.push(refund.id);
    }
    res.json({ settled });
  });
  r.post('/admin', async (req, res) => {
    const { email, password, name = 'E2E Admin' } = req.body || {};
    await User.deleteOne({ email });
    const user = await User.create({ name, email, password, role: 'admin', isVerified: true });
    res.json({ id: String(user._id) });
  });
  a.use('/__e2e', r);
}

app = createApp({ mountTestRoutes });
const server = http.createServer(app);
initSocket(server);
startWorkers({ runSweepers: true, standalone: false });
server.listen(port, () => console.log(`[e2e-api] ready on http://localhost:${port}`));

async function shutdown() {
  server.close();
  await replSet.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
