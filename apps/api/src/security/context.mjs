import { AsyncLocalStorage } from 'node:async_hooks';

// Request-scoped context (plan §3.3): { userId, channelId, role, requestId }
const als = new AsyncLocalStorage();

export function withContext(ctx, fn) {
  return als.run(ctx, fn);
}

export function context() {
  return als.getStore() || {};
}

// NB: no currentChannelId() — an invented channel id was BE-01's whole
// defect. Callers that need a channel take it from the resolved request
// (req.channelId) and pass it explicitly.

export function currentUserId() {
  return context().userId || null;
}
