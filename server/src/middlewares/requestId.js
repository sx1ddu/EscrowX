import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';

const storage = new AsyncLocalStorage();
const REQUEST_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

export function generateRequestId() {
  return `req_${crypto.randomBytes(12).toString('hex')}`;
}

export function getRequestContext() {
  return storage.getStore() || {};
}

export function setRequestActor(actorId) {
  const store = storage.getStore();
  if (store) {
    store.actorId = actorId ? String(actorId) : undefined;
  }
}

export function requestIdMiddleware(req, res, next) {
  const inbound = req.headers['x-request-id'];
  const requestId =
    typeof inbound === 'string' && REQUEST_ID_RE.test(inbound)
      ? inbound
      : generateRequestId();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  storage.run({ requestId, actorId: undefined }, () => {
    next();
  });
}
