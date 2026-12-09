import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  toPaiseFromRupeeString,
  formatPaise,
  calculateFee,
  rupeesToPaise,
} from '../../src/utils/money.js';

describe('TC-MONEY-01 Integer Paise Money Utilities', () => {
  it('parses valid rupee strings to integer paise and rejects invalid inputs', () => {
    assert.equal(toPaiseFromRupeeString('1,234.5'), 123450);
    assert.equal(toPaiseFromRupeeString('0.1'), 10);
    assert.equal(toPaiseFromRupeeString('1000.00'), 100000);
    assert.equal(toPaiseFromRupeeString('19.99'), 1999);

    assert.throws(
      () => toPaiseFromRupeeString('1.234'),
      (err) => err.code === 'VALIDATION_ERROR' && /Invalid rupee amount/.test(err.details?.fieldErrors?.amount?.[0])
    );
    assert.throws(
      () => toPaiseFromRupeeString('-1'),
      (err) => err.code === 'VALIDATION_ERROR'
    );
    assert.throws(
      () => toPaiseFromRupeeString('0'),
      (err) => err.code === 'VALIDATION_ERROR' && /positive/.test(err.details?.fieldErrors?.amount?.[0])
    );
    assert.throws(
      () => toPaiseFromRupeeString('abc'),
      (err) => err.code === 'VALIDATION_ERROR'
    );
  });

  it('formats integer paise without floating point drift', () => {
    assert.equal(formatPaise(123450), '₹1,234.50');
    assert.equal(formatPaise(100000), '₹1,000.00');
    assert.equal(formatPaise(5), '₹0.05');
  });

  it('calculates deterministic floor fee and converts legacy rupees', () => {
    assert.deepEqual(calculateFee(100000, 200), { feeInPaise: 2000, sellerAmountInPaise: 98000 });
    assert.deepEqual(calculateFee(101, 200), { feeInPaise: 2, sellerAmountInPaise: 99 });
    assert.equal(rupeesToPaise(19.99), 1999);
  });
});
