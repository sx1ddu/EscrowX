import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { z } from 'zod';
import { createApp } from '../helpers/setup.js';
import { validate } from '../../src/middlewares/validate.js';
import { idParams } from '../../src/validators/common.js';

describe('TC-SEC-05 Validation Integration', () => {
  const testApp = createApp({
    mountTestRoutes(app) {
      app.post(
        '/__test/validate/:id',
        validate({
          params: idParams,
          query: z.object({ status: z.string().optional() }).strict(),
          body: z.object({ title: z.string().min(3) }).strict(),
        }),
        (req, res) => res.json({ ok: true, valid: req.valid })
      );
    },
  });

  it('rejects operator injection in query and unknown body keys with 400 VALIDATION_ERROR', async () => {
    const r1 = await request(testApp)
      .post('/__test/validate/507f1f77bcf86cd799439011?status[$ne]=x')
      .send({ title: 'Valid Title' });
    assert.equal(r1.status, 400);
    assert.equal(r1.body.error.code, 'VALIDATION_ERROR');

    const r2 = await request(testApp)
      .post('/__test/validate/507f1f77bcf86cd799439011')
      .send({ title: 'Valid Title', isAdmin: true });
    assert.equal(r2.status, 400);
    assert.equal(r2.body.error.code, 'VALIDATION_ERROR');

    const r3 = await request(testApp)
      .post('/__test/validate/507f1f77bcf86cd799439011')
      .send({ title: 'Valid Title' });
    assert.equal(r3.status, 200);
    assert.equal(r3.body.valid.body.title, 'Valid Title');
  });
});
