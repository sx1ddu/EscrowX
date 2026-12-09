#!/usr/bin/env node
/**
 * Seeds realistic data through the public API and measures latency/throughput
 * with autocannon. Numbers in the README "Performance metrics" section come
 * from this script.
 *
 * Usage (from the repo root):
 *   E2E_REDIS_URL=redis://127.0.0.1:6379 RATE_LIMIT_GLOBAL_MAX=100000000 \
 *     node server/tests/e2e/e2e-server.mjs                                       # terminal 1
 *   npm run perf                                                                 # terminal 2
 *
 * The target is the E2E test API (in-memory MongoDB replica set + real Redis +
 * fake Razorpay), so payment verification can be measured without a real
 * gateway. Per-IP rate limits are raised in that harness; production keeps them.
 * Env: PERF_API_URL (default http://localhost:5055), PERF_DURATION (s, default 10),
 *      PERF_CONNECTIONS (default 20), PERF_API_PID (to sample RSS from /proc).
 */
import fs from 'node:fs';
import autocannon from 'autocannon';

const API = process.env.PERF_API_URL || 'http://localhost:5055';
const DURATION = Number(process.env.PERF_DURATION || 10);
const CONNECTIONS = Number(process.env.PERF_CONNECTIONS || 20);
const tag = Date.now().toString(36);

async function call(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}

async function registerUser(role) {
  const email = `${role}.${tag}@perf.example.com`;
  const password = `${role}#Perf12345`;
  const { data } = await call('/api/auth/register', { method: 'POST', body: { name: `Perf ${role}`, email, password, role } });
  const { code } = await call(`/__e2e/otp?email=${encodeURIComponent(email)}`);
  const verified = await call('/api/auth/verify-otp', { method: 'POST', body: { userId: data.userId, otp: code } });
  return { email, password, token: verified.data.accessToken, id: verified.data.user._id };
}

function rssMb(pid) {
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const kb = Number(/VmRSS:\s+(\d+)/.exec(status)[1]);
    return Math.round(kb / 1024);
  } catch {
    return null;
  }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function main() {
  const pid = process.env.PERF_API_PID;
  const rssBefore = pid ? rssMb(pid) : null;

  console.log('Seeding through the API...');
  const seller = await registerUser('seller');
  const buyer = await registerUser('buyer');
  await call('/__e2e/admin', { method: 'POST', body: { email: `admin.${tag}@perf.example.com`, password: 'Admin#Perf12345' } });
  const admin = await call('/api/auth/login', { method: 'POST', body: { email: `admin.${tag}@perf.example.com`, password: 'Admin#Perf12345' } });
  const adminToken = admin.data.accessToken;

  const categories = ['Electronics', 'Books', 'Furniture', 'Clothing'];
  const productIds = [];
  for (let i = 0; i < 300; i += 1) {
    const { data } = await call('/api/products', {
      method: 'POST',
      token: seller.token,
      body: {
        title: `Perf item ${i} ${i % 3 === 0 ? 'laptop' : 'camera'}`,
        description: 'Seeded listing used for load testing the catalog endpoints.',
        priceInPaise: 10_000 + i * 137,
        category: categories[i % categories.length],
        city: 'Hyderabad',
      },
    });
    productIds.push(data.product._id);
  }

  // Orders with verified payments; the verify round-trip is timed individually.
  const verifyMs = [];
  const createOrderMs = [];
  for (let i = 0; i < 40; i += 1) {
    let t = performance.now();
    const order = await call('/api/orders', { method: 'POST', token: buyer.token, body: { productId: productIds[i], deliveryMethod: 'pickup' } });
    createOrderMs.push(performance.now() - t);
    const orderId = order.data.order._id;
    const attempt = await call('/api/payments/create-order', { method: 'POST', token: buyer.token, body: { orderId } });
    const signed = await call('/__e2e/pay', { method: 'POST', body: { razorpayOrderId: attempt.data.razorpayOrderId } });
    t = performance.now();
    await call('/api/payments/verify', { method: 'POST', token: buyer.token, body: signed });
    verifyMs.push(performance.now() - t);
  }

  const chat = await call('/api/chats/start', { method: 'POST', token: buyer.token, body: { recipientId: seller.id, productId: productIds[0] } });
  const chatId = chat.data.chatId;
  for (let i = 0; i < 200; i += 1) {
    await call(`/api/chats/${chatId}/messages`, { method: 'POST', token: i % 2 ? seller.token : buyer.token, body: { content: `perf message ${i}` } });
  }

  const scenarios = [
    { name: 'GET /health', path: '/health' },
    { name: 'GET /api/products (catalog page 1)', path: '/api/products?page=1&limit=12&sort=newest' },
    { name: 'GET /api/products?search=laptop', path: '/api/products?search=laptop&limit=12' },
    { name: 'GET /api/products/:id', path: `/api/products/${productIds[150]}` },
    { name: 'GET /api/orders/my (buyer history)', path: '/api/orders/my?limit=20', token: buyer.token },
    { name: 'GET /api/payments/wallet (seller)', path: '/api/payments/wallet', token: seller.token },
    { name: 'GET /api/chats/:id/messages', path: `/api/chats/${chatId}/messages?limit=30`, token: buyer.token },
    { name: 'GET /api/admin/stats', path: '/api/admin/stats', token: adminToken },
  ];

  const results = [];
  for (const s of scenarios) {
    const r = await autocannon({
      url: `${API}${s.path}`,
      connections: CONNECTIONS,
      duration: DURATION,
      headers: s.token ? { authorization: `Bearer ${s.token}` } : {},
    });
    results.push({
      scenario: s.name,
      reqPerSec: Math.round(r.requests.average),
      p50ms: r.latency.p50,
      p97_5ms: r.latency.p97_5,
      p99ms: r.latency.p99,
      errors: r.errors + r.timeouts,
      non2xx: r.non2xx,
      statusCodes: r.statusCodeStats,
      requests: r.requests.total,
    });
    console.log(results.at(-1));
  }

  const summary = {
    conditions: { api: API, durationSec: DURATION, connections: CONNECTIONS, node: process.version, seeded: { products: 300, paidOrders: 40, chatMessages: 200 } },
    writes: {
      createOrderMedianMs: Math.round(median(createOrderMs)),
      verifyPaymentMedianMs: Math.round(median(verifyMs)),
      verifyPaymentMaxMs: Math.round(Math.max(...verifyMs)),
    },
    load: results,
    apiRssMb: pid ? { before: rssBefore, after: rssMb(pid) } : 'set PERF_API_PID to sample',
  };
  console.log(JSON.stringify(summary, null, 2));
  if (process.env.PERF_OUT) fs.writeFileSync(process.env.PERF_OUT, JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
