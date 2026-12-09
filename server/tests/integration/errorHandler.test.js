import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { createApp } from '../helpers/setup.js';
import { Errors } from '../../src/utils/errors.js';

describe('TC-SEC-06 Safe Error Handler & Envelope', () => {
  const testApp = createApp({
    mountTestRoutes(app) {
      app.get('/__test/type-error', () => {
        const x = undefined;
        return x.nonExistentProperty();
      });
      app.get('/__test/app-error', () => {
        throw Errors.conflict('INSUFFICIENT_BALANCE', 'Not enough funds', { availableInPaise: 50 });
      });
      app.get('/__test/cast-error', () => {
        throw new mongoose.Error.CastError('ObjectId', 'bad-id', 'orderId');
      });
      app.get('/__test/dup-error', () => {
        const err = new Error('E11000 duplicate key');
        err.code = 11000;
        err.keyValue = { email: 'a@b.com' };
        throw err;
      });
      app.get('/__test/jwt-expired', () => {
        throw new jwt.TokenExpiredError('jwt expired', new Date());
      });
    },
  });

  it('masks unexpected TypeError as 500 Internal server error with requestId and no stack in test/prod', async () => {
    const res = await request(testApp).get('/__test/type-error').set('X-Request-Id', 'req-test-123456');
    assert.equal(res.status, 500);
    assert.equal(res.headers['x-request-id'], 'req-test-123456');
    assert.equal(res.body.success, false);
    assert.equal(res.body.message, 'Internal server error');
    assert.equal(res.body.error.code, 'INTERNAL_SERVER_ERROR');
    assert.equal(res.body.error.requestId, 'req-test-123456');
    assert.equal(res.body.stack, undefined);
  });

  it('maps AppError, CastError, E11000, and TokenExpiredError to proper codes', async () => {
    const r1 = await request(testApp).get('/__test/app-error');
    assert.equal(r1.status, 409);
    assert.equal(r1.body.error.code, 'INSUFFICIENT_BALANCE');
    assert.deepEqual(r1.body.error.details, { availableInPaise: 50 });

    const r2 = await request(testApp).get('/__test/cast-error');
    assert.equal(r2.status, 400);
    assert.equal(r2.body.error.code, 'VALIDATION_ERROR');

    const r3 = await request(testApp).get('/__test/dup-error');
    assert.equal(r3.status, 409);
    assert.equal(r3.body.error.code, 'DUPLICATE_REQUEST');

    const r4 = await request(testApp).get('/__test/jwt-expired');
    assert.equal(r4.status, 401);
    assert.equal(r4.body.error.code, 'TOKEN_EXPIRED');
  });
});
