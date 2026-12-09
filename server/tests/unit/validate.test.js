import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { validate, sanitizeNoSQL } from '../../src/middlewares/validate.js';
import { objectId, paise, cursorQuery } from '../../src/validators/common.js';

describe('TC-SEC-05 Zod Validation & Sanitizer Foundation', () => {
  it('validates body, params, query and sets req.valid; rejects unknown keys on .strict()', () => {
    const mw = validate({
      params: z.object({ id: objectId }).strict(),
      body: z.object({ amountInPaise: paise }).strict(),
      query: cursorQuery,
    });

    const reqOk = {
      params: { id: '507f1f77bcf86cd799439011' },
      body: { amountInPaise: 10000 },
      query: { limit: '10' },
      headers: {},
    };
    let nextErr = null;
    mw(reqOk, {}, (err) => {
      nextErr = err;
    });
    assert.equal(nextErr, undefined);
    assert.equal(reqOk.valid.body.amountInPaise, 10000);
    assert.equal(reqOk.valid.query.limit, 10);

    const reqExtra = {
      params: { id: '507f1f77bcf86cd799439011' },
      body: { amountInPaise: 10000, role: 'admin' },
      query: {},
      headers: {},
    };
    mw(reqExtra, {}, (err) => {
      nextErr = err;
    });
    assert.equal(nextErr.status, 400);
    assert.equal(nextErr.code, 'VALIDATION_ERROR');
  });

  it('sanitizeNoSQL strips $ and . keys from body without touching req.query', () => {
    const req = {
      body: { email: 'a@b.com', $ne: 'x', nested: { 'a.b': 1, ok: 2 } },
      query: { status: { $ne: 'x' } },
      params: {},
    };
    sanitizeNoSQL(req, {}, () => {});
    assert.deepEqual(req.body, { email: 'a@b.com', nested: { ok: 2 } });
    assert.deepEqual(req.query, { status: { $ne: 'x' } });
  });
});
