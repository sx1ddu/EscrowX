import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Order from '../src/models/order.model.js';
import {
  calculateFee,
  formatPaise,
  rupeesToPaise,
  toPaiseFromRupeeString,
} from '../src/utils/money.js';

describe('Monetary Invariants & Integer Paise Mathematics (T2.1)', () => {
  it('converts standard rupee values and strings to integer paise precisely', () => {
    assert.equal(rupeesToPaise(100), 10000);
    assert.equal(rupeesToPaise(49.99), 4999);
    assert.equal(rupeesToPaise(0.01), 1);
    assert.equal(rupeesToPaise(0), 0);
    assert.equal(toPaiseFromRupeeString('1,234.50'), 123450);
    assert.equal(toPaiseFromRupeeString('0.1'), 10);
    assert.equal(formatPaise(123450), '₹1,234.50');
  });

  it('calculates 2% platform fee (200 bps) and seller amount without float drift', () => {
    const productPriceInPaise = 250_000;
    const { feeInPaise, sellerAmountInPaise } = calculateFee(productPriceInPaise, 200);
    assert.equal(feeInPaise, 5_000);
    assert.equal(sellerAmountInPaise, 245_000);
    assert.equal(feeInPaise + sellerAmountInPaise, productPriceInPaise);
  });

  it('applies deterministic floor rounding on odd amounts (DEC-06)', () => {
    const amountInPaise = 99_999; // ₹999.99 * 200 bps = 1999.98 -> floor 1999
    const { feeInPaise, sellerAmountInPaise } = calculateFee(amountInPaise, 200);
    assert.equal(feeInPaise, 1999);
    assert.equal(sellerAmountInPaise, 98_000);
    assert.equal(feeInPaise + sellerAmountInPaise, amountInPaise);
  });

  it('TC-MONEY-02: Order schema rejects inconsistent fee splits (INV-11)', async () => {
    const order = new Order({
      buyer: new mongoose.Types.ObjectId(),
      seller: new mongoose.Types.ObjectId(),
      product: new mongoose.Types.ObjectId(),
      amountInPaise: 100_000,
      feeInPaise: 2_000,
      sellerAmountInPaise: 97_999,
      feeBps: 200,
    });
    await assert.rejects(() => order.validate(), /INV-11/);
  });
});
