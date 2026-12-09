import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  ESCROW_STATES,
  TERMINAL_STATES,
  TRANSITIONS,
} from '../../src/services/escrowStateMachine.js';
import { calculateFee } from '../../src/utils/money.js';

describe('TC-PROP-01..03 Escrow Lifecycle & Double-Entry Conservation Property Tests', () => {
  const transitionEntries = Object.entries(TRANSITIONS);

  it('TC-PROP-01: no transition can leave any terminal state regardless of actor or event sequence', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TERMINAL_STATES),
        fc.array(fc.constantFrom(...transitionEntries.map(([k]) => k)), { minLength: 1, maxLength: 10 }),
        (terminalState, attemptedIds) => {
          for (const id of attemptedIds) {
            const rule = TRANSITIONS[id];
            assert.notEqual(rule.from, terminalState, `Terminal state ${terminalState} must have zero outgoing edges`);
          }
        }
      ),
      { numRuns: 300 }
    );
  });

  it('TC-PROP-02: any valid path through TRANSITIONS reaches at most one terminal state cleanly', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 1, maxLength: 15 }),
        (picks) => {
          let state = ESCROW_STATES.PENDING;
          let steps = 0;
          for (const p of picks) {
            const available = transitionEntries.filter(([, rule]) => rule.from === state);
            if (available.length === 0) break;
            const [, chosen] = available[p % available.length];
            state = chosen.to;
            steps += 1;
            assert.ok(steps <= 6, `Escrow lifecycle should not cycle infinitely (steps=${steps})`);
          }
          assert.ok(Object.values(ESCROW_STATES).includes(state));
        }
      ),
      { numRuns: 500 }
    );
  });

  it('TC-PROP-03: trial balance and accounting conservation hold across arbitrary multi-order & payout sequences', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            amountInPaise: fc.integer({ min: 100, max: 500_000_00 }),
            feeBps: fc.integer({ min: 0, max: 500 }),
            outcome: fc.constantFrom('release', 'refund', 'open'),
            withdrawSharePct: fc.integer({ min: 0, max: 100 }),
            payoutOutcome: fc.constantFrom('complete', 'fail', 'pending'),
          }),
          { minLength: 1, maxLength: 20 }
        ),
        (orders) => {
          let totalDebits = 0;
          let totalCredits = 0;
          let platformCash = 0;
          let escrowLiability = 0;
          let sellerAvailable = 0;
          let sellerReserved = 0;
          let platformRevenue = 0;
          let refundPayable = 0;
          let totalWithdrawn = 0;

          const post = (debits, credits) => {
            const dSum = debits.reduce((a, b) => a + b, 0);
            const cSum = credits.reduce((a, b) => a + b, 0);
            assert.equal(dSum, cSum);
            totalDebits += dSum;
            totalCredits += cSum;
          };

          for (const o of orders) {
            // 1. Fund: DR Platform Cash, CR Escrow Liability
            post([o.amountInPaise], [o.amountInPaise]);
            platformCash += o.amountInPaise;
            escrowLiability += o.amountInPaise;

            if (o.outcome === 'release') {
              const { feeInPaise, sellerAmountInPaise } = calculateFee(o.amountInPaise, o.feeBps);
              post([o.amountInPaise], [sellerAmountInPaise, feeInPaise]);
              escrowLiability -= o.amountInPaise;
              sellerAvailable += sellerAmountInPaise;
              platformRevenue += feeInPaise;
            } else if (o.outcome === 'refund') {
              post([o.amountInPaise], [o.amountInPaise]);
              escrowLiability -= o.amountInPaise;
              refundPayable += o.amountInPaise;

              // Settle refund: DR Refund Payable, CR Platform Cash
              post([o.amountInPaise], [o.amountInPaise]);
              refundPayable -= o.amountInPaise;
              platformCash -= o.amountInPaise;
            }
          }

          // Optional payouts from sellerAvailable
          if (sellerAvailable > 0) {
            const reqAmount = Math.floor((sellerAvailable * (orders[0]?.withdrawSharePct || 0)) / 100);
            if (reqAmount > 0) {
              post([reqAmount], [reqAmount]);
              sellerAvailable -= reqAmount;
              sellerReserved += reqAmount;

              if (orders[0].payoutOutcome === 'complete') {
                post([reqAmount], [reqAmount]);
                sellerReserved -= reqAmount;
                platformCash -= reqAmount;
                totalWithdrawn += reqAmount;
              } else if (orders[0].payoutOutcome === 'fail') {
                post([reqAmount], [reqAmount]);
                sellerReserved -= reqAmount;
                sellerAvailable += reqAmount;
              }
            }
          }

          assert.equal(totalDebits, totalCredits);
          assert.ok(platformCash >= 0);
          assert.ok(sellerAvailable >= 0);
          assert.ok(sellerReserved >= 0);
          assert.equal(
            platformCash,
            escrowLiability + sellerAvailable + sellerReserved + platformRevenue + refundPayable
          );
          assert.ok(totalWithdrawn >= 0);
        }
      ),
      { numRuns: 300 }
    );
  });
});
