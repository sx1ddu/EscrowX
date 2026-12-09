/**
 * Browser end-to-end tests for the main EscrowX workflows (README "Testing").
 *
 * Runs a real Chrome against the production client build and the real API
 * (server/tests/e2e/e2e-server.mjs: in-memory MongoDB replica set, fake Razorpay
 * gateway with real HMAC signatures, captured OTP emails). Started by e2e/run.mjs.
 *
 *   A  buyer + seller register with OTP, seller lists a product
 *   B  buyer orders and pays (Razorpay Checkout stub -> real /payments/verify)
 *   C  seller marks delivered, buyer confirms -> escrow released to the wallet
 *   D  seller requests a payout, admin approves and completes it with a UTR
 *   E  second purchase: buyer disputes, admin resolves for the buyer, refund
 *      is submitted to the gateway and settled by a signed webhook
 *   F  reconciliation (ledger checks) passes for everything above
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const WEB = process.env.E2E_WEB_URL || 'http://localhost:4174';
const API = process.env.E2E_API_URL || 'http://localhost:5055';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const run = Date.now().toString(36);

const seller = { name: 'Sam Seller', email: `seller.${run}@example.com`, password: 'Seller#Pass123' };
const buyer = { name: 'Bea Buyer', email: `buyer.${run}@example.com`, password: 'Buyer#Pass123' };
const admin = { name: 'Ada Admin', email: `admin.${run}@example.com`, password: 'Admin#Pass123' };

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

async function waitUntil(fn, { timeout = 20_000, label = 'condition' } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

// Razorpay Checkout replacement: same contract as checkout.js (constructor +
// open() + handler callback), but the "payment" is completed by the test API,
// which returns a correctly signed response for the real /payments/verify.
const CHECKOUT_STUB = `
window.Razorpay = function (options) {
  this.open = async function () {
    const res = await fetch('${API}/__e2e/pay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ razorpayOrderId: options.order_id })
    });
    options.handler(await res.json());
  };
};`;

describe('EscrowX end-to-end workflows (real browser)', () => {
  let browser;
  const pages = {};
  const consoleErrors = [];

  async function newUserPage(key) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.route('https://checkout.razorpay.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: CHECKOUT_STUB })
    );
    const page = await context.newPage();
    page.on('pageerror', (err) => consoleErrors.push(`${key}: ${err.message}`));
    pages[key] = page;
    return page;
  }

  async function register(page, user, role) {
    await page.goto(`${WEB}/register`);
    await page.locator('input[type=radio]').nth(role === 'seller' ? 1 : 0).check({ force: true });
    await page.fill('input[placeholder="e.g. Johnathan Doe"]', user.name);
    await page.fill('input[type=email]', user.email);
    await page.fill('input[type=password]', user.password);
    await page.click('button:has-text("Generate Verification Code")');
    await page.waitForURL('**/verify-otp');
    const { body } = await waitUntil(async () => {
      const r = await api(`/__e2e/otp?email=${encodeURIComponent(user.email)}`);
      return r.status === 200 ? r : null;
    }, { label: `OTP for ${user.email}` });
    const boxes = page.locator('input[maxlength="1"]');
    for (let i = 0; i < body.code.length; i += 1) await boxes.nth(i).fill(body.code[i]);
    await page.click('button:has-text("Verify Code")');
    await page.waitForURL(`${WEB}/`);
  }

  async function login(page, user) {
    await page.goto(`${WEB}/login`);
    await page.fill('input[placeholder="name@example.com"]', user.email);
    await page.fill('input[type=password]', user.password);
    await page.click('button[type=submit]');
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  }

  async function apiToken(user) {
    const r = await api('/api/auth/login', { method: 'POST', body: { email: user.email, password: user.password } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.data.accessToken;
  }

  async function createListing(page, { title, priceRupees }) {
    await page.goto(`${WEB}/seller/listings/new`);
    await page.fill('input[name=title]', title);
    await page.fill('input[placeholder="0.00"]', priceRupees);
    await page.selectOption('select[name=category]', 'Electronics');
    await page.fill('textarea[name=description]', 'Lightly used, all accessories included, tested end to end.');
    await page.fill('input[name=city]', 'Hyderabad');
    await page.click('button:has-text("Publish Listing")');
    await page.waitForURL((url) => !url.pathname.endsWith('/new'), { timeout: 15_000 });
  }

  async function buyAndPay(page, title) {
    await page.goto(`${WEB}/`);
    await page.click(`text=${title}`);
    await page.waitForURL('**/products/**');
    await page.fill('input[placeholder="Street address (optional)"]', '12 MG Road');
    await page.fill('input[placeholder="City"]', 'Hyderabad');
    await page.fill('input[placeholder="State"]', 'Telangana');
    await page.fill('input[placeholder="6-digit Pincode"]', '500001');
    // Placing the order opens Razorpay Checkout (stubbed); afterwards the buyer
    // is taken to the order page.
    await page.click('form button[type=submit]');
    await page.waitForURL('**/orders/**', { timeout: 20_000 });
    return page.url().split('/orders/')[1].split(/[?#]/)[0];
  }

  async function orderStatus(orderId, token) {
    const r = await api(`/api/orders/${orderId}`, { token });
    return r.body?.data?.order?.escrowStatus;
  }

  before(async () => {
    browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
    const r = await api('/__e2e/admin', { method: 'POST', body: admin });
    assert.equal(r.status, 200, 'test API must be running (npm run test:e2e)');
  });

  after(async () => {
    await browser?.close();
  });

  it('A: buyer and seller register with OTP; seller lists a product', async () => {
    const sp = await newUserPage('seller');
    await register(sp, seller, 'seller');
    const bp = await newUserPage('buyer');
    await register(bp, buyer, 'buyer');

    await createListing(sp, { title: `Camera ${run}`, priceRupees: '25000.50' });
    await createListing(sp, { title: `Headphones ${run}`, priceRupees: '4999' });

    const list = await api(`/api/products?search=${run}`);
    assert.equal(list.body.data.total, 2);
    const camera = list.body.data.products.find((p) => p.title.startsWith('Camera'));
    assert.equal(camera.priceInPaise, 2_500_050, 'rupee input stored as integer paise');
  });

  let cameraOrderId;
  it('B: buyer orders and pays; the order is funded only after server verification', async () => {
    const bp = pages.buyer;
    cameraOrderId = await buyAndPay(bp, `Camera ${run}`);
    const token = await apiToken(buyer);
    await waitUntil(async () => (await orderStatus(cameraOrderId, token)) === 'funded', { label: 'order funded' });
    await bp.reload();
    await bp.waitForSelector('text=/funded/i');
  });

  it('C: seller marks delivered, buyer confirms, escrow is released to the seller wallet', async () => {
    const sp = pages.seller;
    await sp.goto(`${WEB}/orders/${cameraOrderId}`);
    await sp.fill('input[placeholder="Courier tracking ID (optional)"]', 'BLUEDART-1234');
    await sp.click('button:has-text("Mark Delivered")');
    const buyerToken = await apiToken(buyer);
    await waitUntil(async () => (await orderStatus(cameraOrderId, buyerToken)) === 'delivered', { label: 'delivered' });

    const bp = pages.buyer;
    await bp.goto(`${WEB}/orders/${cameraOrderId}`);
    await bp.click('button:has-text("Confirm Delivery & Release Escrow")');
    await waitUntil(async () => (await orderStatus(cameraOrderId, buyerToken)) === 'released', { label: 'released' });

    const sellerToken = await apiToken(seller);
    const wallet = (await api('/api/payments/wallet', { token: sellerToken })).body.data.wallet;
    // 2% fee floor-rounded: 2,500,050 paise -> fee 50,001 -> seller 2,450,049
    assert.equal(wallet.availableInPaise, 2_450_049);
    await sp.goto(`${WEB}/seller/wallet`);
    await sp.waitForSelector('text=/24,500\\.49/');
  });

  it('D: seller requests a payout; admin approves and completes it with a bank reference', async () => {
    const sp = pages.seller;
    await sp.goto(`${WEB}/seller/wallet`);
    await sp.click('button:has-text("Request Bank Payout")');
    const amountInput = sp.locator('input[placeholder="0.00"]').first();
    await amountInput.fill('10000');
    await sp.fill('input[placeholder="As registered on bank account"]', 'Sam Seller');
    await sp.fill('input[placeholder="HDFC0001234"]', 'HDFC0001234');
    await sp.fill('input[placeholder="9–18 digits"]', '123456789012');
    await sp.fill('input[placeholder="Re-enter account number"]', '123456789012');
    await sp.locator('form button[type=submit]').last().click();

    const sellerToken = await apiToken(seller);
    await waitUntil(async () => {
      const w = (await api('/api/payments/wallet', { token: sellerToken })).body.data.wallet;
      return w.reservedInPaise === 1_000_000 && w.availableInPaise === 1_450_049;
    }, { label: 'payout reserved' });

    const ap = await newUserPage('admin');
    await login(ap, admin);
    await ap.goto(`${WEB}/admin/payouts`);
    await ap.click('button:has-text("Approve")');
    const adminToken = await apiToken(admin);
    const payoutId = await waitUntil(async () => {
      const r = await api('/api/admin/payouts?status=processing', { token: adminToken });
      return r.body.data.items[0]?._id;
    }, { label: 'payout processing' });
    await ap.reload();
    await ap.click('button:has-text("Complete UTR")');
    await ap.fill('input[placeholder="UTR1234567890"]', 'UTR998877665544');
    await ap.click('form button:has-text("Confirm")');
    await waitUntil(async () => {
      const r = await api('/api/admin/payouts?status=completed', { token: adminToken });
      return r.body.data.items.some((p) => String(p._id) === String(payoutId));
    }, { label: 'payout completed' });

    const w = (await api('/api/payments/wallet', { token: sellerToken })).body.data.wallet;
    assert.equal(w.reservedInPaise, 0);
    assert.equal(w.availableInPaise, 1_450_049);
  });

  it('E: dispute resolved for the buyer refunds through the gateway and settles by webhook', async () => {
    const bp = pages.buyer;
    const orderId = await buyAndPay(bp, `Headphones ${run}`);
    const buyerToken = await apiToken(buyer);
    await waitUntil(async () => (await orderStatus(orderId, buyerToken)) === 'funded', { label: 'second order funded' });

    await bp.goto(`${WEB}/orders/${orderId}`);
    await bp.click('button:has-text("Open Dispute")');
    await bp.fill('textarea[placeholder="Describe the issue clearly for admin arbitration..."]', 'The seller has not shipped and stopped replying to messages.');
    await bp.click('button:has-text("Submit Dispute")');
    await waitUntil(async () => (await orderStatus(orderId, buyerToken)) === 'disputed', { label: 'disputed' });

    const ap = pages.admin;
    await ap.goto(`${WEB}/admin/disputes`);
    await ap.click('button:has-text("Arbitrate")');
    await ap.locator('form select').selectOption('buyer');
    await ap.fill('textarea[placeholder="Document evidence reviewed and reasoning for audit trail..."]', 'No proof of shipment supplied by the seller within the window.');
    await ap.click('button:has-text("Execute Resolution")');
    await waitUntil(async () => (await orderStatus(orderId, buyerToken)) === 'refunded', { label: 'refunded' });

    // The worker submits the refund to the gateway (Redis down -> inline outbox path).
    await waitUntil(async () => {
      const r = await api('/api/payments/refunds', { token: buyerToken });
      return r.body.data.items.find((x) => x.orderId === orderId && x.status === 'processing');
    }, { timeout: 30_000, label: 'refund submitted to gateway' });

    await api('/__e2e/refunds/settle-all', { method: 'POST' });
    await waitUntil(async () => {
      const r = await api('/api/payments/refunds', { token: buyerToken });
      return r.body.data.items.find((x) => x.orderId === orderId && x.status === 'processed');
    }, { timeout: 30_000, label: 'refund processed' });

    await bp.goto(`${WEB}/refunds`);
    await bp.waitForSelector('text=/processed/i');
  });

  it('F: ledger reconciliation passes and no page threw a JavaScript error', async () => {
    const adminToken = await apiToken(admin);
    const r = await api('/api/admin/reconciliation', { token: adminToken });
    assert.equal(r.status, 200);
    const failed = r.body.data.report.checks.filter((c) => !c.ok);
    assert.deepEqual(failed, [], JSON.stringify(failed));
    assert.deepEqual(consoleErrors, []);
  });
});
