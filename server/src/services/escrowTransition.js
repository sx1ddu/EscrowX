import Order from '../models/order.model.js';
import { TRANSITIONS, ALLOWED_SET_FIELDS } from './escrowStateMachine.js';
import { Errors } from '../utils/errors.js';
import { assertObjectId } from '../utils/ids.js';
import BUSINESS from '../config/business.js';

function buildPartyFilter(transition, actor) {
  const allowsBuyer = transition.actors.includes('buyer');
  const allowsSeller = transition.actors.includes('seller');
  if (allowsBuyer && allowsSeller) {
    return { $or: [{ buyer: actor.userId }, { seller: actor.userId }] };
  }
  if (allowsBuyer) {
    return { buyer: actor.userId };
  }
  if (allowsSeller) {
    return { seller: actor.userId };
  }
  return {};
}

function assertActorAllowed(transition, actor) {
  if (!actor || !actor.kind) {
    throw new Error('transitionOrder requires an actor');
  }
  if (actor.kind === 'system') {
    if (!transition.actors.includes('system')) {
      throw Errors.forbidden('System actor is not allowed for this transition');
    }
    return;
  }
  if (actor.kind === 'user') {
    assertObjectId(actor.userId, 'actor.userId');
    if (transition.actors.includes('admin')) {
      if (actor.role !== 'admin') {
        throw Errors.forbidden('Only an admin can perform this transition');
      }
      return;
    }
    if (!transition.actors.includes('buyer') && !transition.actors.includes('seller')) {
      throw Errors.forbidden('User actor is not allowed for this transition');
    }
    return;
  }
  throw new Error(`Invalid actor kind: ${actor.kind}`);
}

/**
 * The ONLY function allowed to change Order.escrowStatus.
 * Must be called inside a MongoDB transaction (session required).
 */
export async function transitionOrder({
  orderId,
  transitionId,
  actor,
  set = {},
  message,
  now = new Date(),
  session,
  returnNullOnConflict = false,
  config = BUSINESS,
}) {
  if (!session) {
    throw new Error('transitionOrder requires a MongoDB session');
  }
  assertObjectId(orderId, 'orderId');

  const transition = TRANSITIONS[transitionId];
  if (!transition) {
    throw new Error(`Unknown transitionId: ${transitionId}`);
  }

  assertActorAllowed(transition, actor);

  const allowedKeys = ALLOWED_SET_FIELDS[transitionId] || new Set();
  for (const key of Object.keys(set)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`Field '${key}' is not allowed in transition ${transitionId}`);
    }
  }

  const partyFilter = actor.kind === 'user' ? buildPartyFilter(transition, actor) : {};
  const guardFilter = transition.guard ? transition.guard(now, config) : {};
  const filter = {
    _id: orderId,
    escrowStatus: transition.from,
    ...partyFilter,
    ...guardFilter,
  };

  const timelineEntry = {
    status: transition.to,
    transitionId,
    message: String(message || `Order moved to ${transition.to}`).slice(0, 300),
    actorKind: actor.kind,
    actorId: actor.kind === 'user' ? actor.userId : actor.job,
    at: now,
    timestamp: now,
  };

  const update = {
    $set: {
      escrowStatus: transition.to,
      ...set,
    },
    $inc: { stateVersion: 1 },
    $push: { timeline: timelineEntry },
  };

  const updated = await Order.findOneAndUpdate(filter, update, {
    returnDocument: 'after',
    session,
    lean: true,
  });

  if (updated) {
    return updated;
  }

  if (returnNullOnConflict) {
    return null;
  }

  const existing = await Order.findById(orderId).session(session).lean();
  if (!existing) {
    throw Errors.notFound('Order');
  }

  if (actor.kind === 'user' && !transition.actors.includes('admin')) {
    const isBuyer = String(existing.buyer) === String(actor.userId);
    const isSeller = String(existing.seller) === String(actor.userId);
    const matchesBuyer = transition.actors.includes('buyer') && isBuyer;
    const matchesSeller = transition.actors.includes('seller') && isSeller;
    if (!matchesBuyer && !matchesSeller) {
      throw Errors.forbidden('You do not have permission to perform this action on this order');
    }
  }

  if (existing.escrowStatus !== transition.from) {
    throw Errors.invalidTransition(existing.escrowStatus);
  }

  if (transitionId === 'E-09') {
    throw Errors.conflict('DISPUTE_WINDOW_CLOSED', 'Dispute window has closed for this order');
  }

  throw Errors.conflict('PRECONDITION_FAILED', 'Transition preconditions were not met', {
    transitionId,
  });
}
