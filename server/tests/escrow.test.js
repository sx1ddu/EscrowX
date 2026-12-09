import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ESCROW_STATES, TRANSITIONS, TERMINAL_STATES } from '../src/services/escrowStateMachine.js';

function isValidTransition(from, to) {
  return Object.values(TRANSITIONS).some((t) => t.from === from && t.to === to);
}

describe('Escrow State Machine Transitions', () => {
  it('defines all 14 transitions E-01 through E-14 and 3 terminal states', () => {
    assert.equal(Object.keys(TRANSITIONS).length, 14);
    assert.deepEqual(TERMINAL_STATES, ['released', 'refunded', 'cancelled']);
  });

  it('allows pending -> funded transition', () => {
    assert.equal(isValidTransition(ESCROW_STATES.PENDING, ESCROW_STATES.FUNDED), true);
  });

  it('allows pending -> cancelled transition', () => {
    assert.equal(isValidTransition(ESCROW_STATES.PENDING, ESCROW_STATES.CANCELLED), true);
  });

  it('allows funded -> delivered transition', () => {
    assert.equal(isValidTransition(ESCROW_STATES.FUNDED, ESCROW_STATES.DELIVERED), true);
  });

  it('allows funded -> released transition (direct buyer release)', () => {
    assert.equal(isValidTransition(ESCROW_STATES.FUNDED, ESCROW_STATES.RELEASED), true);
  });

  it('allows funded -> disputed transition', () => {
    assert.equal(isValidTransition(ESCROW_STATES.FUNDED, ESCROW_STATES.DISPUTED), true);
  });

  it('allows funded -> refunded transition (E-12/E-13/E-14)', () => {
    assert.equal(isValidTransition(ESCROW_STATES.FUNDED, ESCROW_STATES.REFUNDED), true);
  });

  it('allows delivered -> released transition', () => {
    assert.equal(isValidTransition(ESCROW_STATES.DELIVERED, ESCROW_STATES.RELEASED), true);
  });

  it('allows delivered -> disputed transition', () => {
    assert.equal(isValidTransition(ESCROW_STATES.DELIVERED, ESCROW_STATES.DISPUTED), true);
  });

  it('allows disputed -> released transition (resolved in favor of seller)', () => {
    assert.equal(isValidTransition(ESCROW_STATES.DISPUTED, ESCROW_STATES.RELEASED), true);
  });

  it('allows disputed -> refunded transition (resolved in favor of buyer)', () => {
    assert.equal(isValidTransition(ESCROW_STATES.DISPUTED, ESCROW_STATES.REFUNDED), true);
  });

  it('forbids pending -> released directly without funding', () => {
    assert.equal(isValidTransition(ESCROW_STATES.PENDING, ESCROW_STATES.RELEASED), false);
  });

  it('forbids terminal states from transitioning', () => {
    for (const term of TERMINAL_STATES) {
      for (const target of Object.values(ESCROW_STATES)) {
        assert.equal(isValidTransition(term, target), false);
      }
    }
  });
});
