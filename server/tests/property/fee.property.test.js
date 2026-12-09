import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { calculateFee } from '../../src/utils/money.js';

describe('TC-PROP-04 Fee Calculation Property Tests', () => {
  it('preserves fee + seller = amount with safe integers for all valid inputs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 1_000_000_000 }),
        fc.integer({ min: 0, max: 1000 }),
        (amountInPaise, feeBps) => {
          const { feeInPaise, sellerAmountInPaise } = calculateFee(amountInPaise, feeBps);
          assert.ok(Number.isSafeInteger(feeInPaise));
          assert.ok(Number.isSafeInteger(sellerAmountInPaise));
          assert.ok(feeInPaise >= 0);
          assert.ok(sellerAmountInPaise >= 0);
          assert.ok(feeInPaise <= amountInPaise);
          assert.equal(feeInPaise + sellerAmountInPaise, amountInPaise);
        }
      ),
      { numRuns: 1000 }
    );
  });
});
