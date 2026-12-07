import { AsyncLocalStorage } from 'node:async_hooks';

// Request-scoped context (plan §3.3): { userId, channelId, role, requestId }
const als = new AsyncLocalStorage();

export function withContext(ctx, fn) {
  return als.run(ctx, fn);
}

export function context() {
  return als.getStore() || {};
}

export function currentChannelId() {
  return context().channelId || 'default';
}

export function currentUserId() {
  return context().userId || null;
}
