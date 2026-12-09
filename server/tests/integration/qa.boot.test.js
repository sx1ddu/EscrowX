/**
 * Process-level regression tests (QA-01, QA-02): the API and the worker are
 * started as real child processes with real environment variables.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function hasRedisServer() {
  try {
    execFileSync('redis-server', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function startProcess(script, env) {
  const child = spawn(process.execPath, [script], {
    cwd: serverRoot,
    env: { ...process.env, NODE_ENV: 'development', LOG_LEVEL: 'info', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.output = '';
  child.stdout.on('data', (d) => (child.output += d));
  child.stderr.on('data', (d) => (child.output += d));
  return child;
}

async function waitFor(predicate, timeoutMs = 30_000, label = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function stop(child, signal = 'SIGTERM') {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve(child.exitCode);
    child.once('exit', (code) => resolve(code));
    child.kill(signal);
  });
}

describe('QA regressions: process boot, config and worker', () => {
  let replSet;
  let mongoUri;

  before(async () => {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: process.env.MONGOMS_VERSION || '7.0.14' },
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    mongoUri = replSet.getUri();
  });

  after(async () => {
    await replSet?.stop();
  });

  it('QA-01: the API listens on PORT, honours RUN_WORKER_IN_API=false and shuts down cleanly', async () => {
    const port = await freePort();
    const api = startProcess('src/server.js', {
      PORT: String(port),
      MONGO_URI: mongoUri,
      DB_NAME: 'escrowx_boot_test',
      REDIS_URL: 'redis://127.0.0.1:1', // unreachable on purpose: API must still boot
      RUN_WORKER_IN_API: 'false',
    });
    try {
      await waitFor(async () => {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/health/ready`);
          return res.status === 200;
        } catch {
          return false;
        }
      }, 40_000, `API on port ${port}`);
      const ready = await (await fetch(`http://127.0.0.1:${port}/health/ready`)).json();
      assert.equal(ready.mongo, 'up');
      assert.equal(ready.redis, 'degraded');
      assert.match(api.output, new RegExp(`Server running on port ${port} in development mode`));
      assert.match(api.output, /Background workers disabled in API/);
      assert.doesNotMatch(api.output, /Background workers started/);
    } finally {
      const code = await stop(api);
      assert.equal(code, 0, `exit code ${code}\n${api.output}`);
      assert.match(api.output, /Shutdown complete/);
    }
  });

  it('QA-02: the standalone worker registers Bull consumers when Redis becomes available after startup', { skip: !hasRedisServer() && 'redis-server not installed' }, async () => {
    const redisPort = await freePort();
    const worker = startProcess('src/worker.js', {
      MONGO_URI: mongoUri,
      DB_NAME: 'escrowx_boot_test',
      REDIS_URL: `redis://127.0.0.1:${redisPort}`,
    });
    let redis;
    try {
      await waitFor(() => /Background workers started/.test(worker.output), 40_000, 'worker start');
      assert.match(worker.output, /Redis not reachable yet/);
      assert.doesNotMatch(worker.output, /Bull consumers registered/);

      // Redis comes up later: the worker must reconnect and start consuming.
      redis = spawn('redis-server', ['--port', String(redisPort), '--save', '', '--appendonly', 'no'], {
        stdio: 'ignore',
      });
      await waitFor(() => /Bull consumers registered/.test(worker.output), 40_000, 'consumer registration');
      assert.match(worker.output, /Payment capture Bull consumer registered/);
    } finally {
      const code = await stop(worker);
      redis?.kill('SIGTERM');
      assert.equal(code, 0, worker.output);
    }
  });

  it('QA-25: production refuses to start without payment secrets and a bank-data key', async () => {
    const { loadConfig } = await import('../../src/config/env.js');
    const base = {
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'x'.repeat(40),
      OTP_PEPPER: 'y'.repeat(40),
    };
    assert.throws(() => loadConfig(base), /RAZORPAY_WEBHOOK_SECRET is required/);
    assert.throws(() => loadConfig(base), /BANK_DATA_ENCRYPTION_KEY/);
    const complete = {
      ...base,
      RAZORPAY_KEY_ID: 'rzp_live_x',
      RAZORPAY_KEY_SECRET: 'secret',
      RAZORPAY_WEBHOOK_SECRET: 'whsec',
      BANK_DATA_ENCRYPTION_KEY: 'a'.repeat(64),
    };
    assert.equal(loadConfig(complete).nodeEnv, 'production');
    assert.throws(() => loadConfig({ ...complete, JWT_ACCESS_SECRET: 'dev-access-secret-minimum-32-chars-0123456789' }), /JWT_ACCESS_SECRET/);
  });

  it('QA-33: malformed business settings fail fast instead of producing NaN fees', async () => {
    const { getBusinessConfig } = await import('../../src/config/business.js');
    assert.throws(() => getBusinessConfig({ PLATFORM_FEE_BPS: 'abc' }), /PLATFORM_FEE_BPS/);
    assert.throws(() => getBusinessConfig({ PLATFORM_FEE_BPS: '20000' }), /PLATFORM_FEE_BPS/);
    assert.throws(() => getBusinessConfig({ PAYOUT_MIN_PAISE: '5000000', PAYOUT_MAX_PAISE: '100000' }), /PAYOUT_MIN_PAISE/);
    assert.equal(getBusinessConfig({}).platformFeeBps, 200);
  });
});
