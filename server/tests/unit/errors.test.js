import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AppError, Errors, ProviderError } from '../../src/utils/errors.js';

describe('TC-SEC-06 AppError Taxonomy', () => {
  it('constructs AppError instances with status, code, message, details, isOperational', () => {
    const err = Errors.invalidTransition('released');
    assert.ok(err instanceof AppError);
    assert.equal(err.status, 409);
    assert.equal(err.code, 'INVALID_STATE_TRANSITION');
    assert.deepEqual(err.details, { currentStatus: 'released' });
    assert.equal(err.isOperational, true);

    const providerErr = new ProviderError('Timeout', { retryable: true, statusCode: 504 });
    assert.equal(providerErr.retryable, true);
    assert.equal(providerErr.statusCode, 504);
  });
});
