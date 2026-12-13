"use client";

import { useEffect, useRef, useState } from "react";

// Live notification stream (audit BE-17).
//
// The API exposes `GET /api/notifications/stream` as Server-Sent Events and
// fans notifications out through Postgres LISTEN/NOTIFY, so the event
// reaches every API instance. The web app used to have no subscriber at all:
// the endpoint existed, was maintained, and nothing listened — realtime that
// was finished on the server and absent in the browser.
//
// This hook is the missing half. It opens one EventSource per browser tab,
// asks every mounted screen to refetch when a notification lands, and
// surfaces errors as a toast banner (an error-level notification is worth
// interrupting for).

export type LiveNotification = {
  id: string;
  channel_id?: string | null;
  type: string;
  level: string;
  title: string;
  message?: string;
  data?: Record<string, any>;
};

type Listener = (n: LiveNotification) => void;
const listeners = new Set<Listener>();
let source: EventSource | null = null;
let refCount = 0;

function ensureStream() {
  if (source) return source;
  const es = new EventSource("/api/notifications/stream", { withCredentials: true });
  es.addEventListener("notification", (ev) => {
    let payload: LiveNotification;
    try { payload = JSON.parse((ev as MessageEvent).data); } catch { return; }
    listeners.forEach(fn => { try { fn(payload); } catch { /* one bad listener must not break the rest */ } });
  });
  es.onerror = () => {
    // EventSource reconnects on its own; nothing to do but avoid an
    // unhandled error in the console.
  };
  source = es;
  return es;
}

export function onLiveNotification(fn: Listener): () => void {
  listeners.add(fn);
  ensureStream();
  refCount++;
  return () => {
    listeners.delete(fn);
    refCount--;
    if (refCount <= 0 && source) { source.close(); source = null; refCount = 0; }
  };
}

/**
 * Subscribe to the notification stream for as long as the component is
 * mounted. `onNotification` fires for every event the server announces.
 */
export function useLiveNotifications(onNotification?: (n: LiveNotification) => void) {
  const [connected, setConnected] = useState(false);
  // the callback lives in a ref so an inline arrow function does not tear the
  // EventSource down and open a new one on every render
  const cb = useRef(onNotification);
  cb.current = onNotification;
  useEffect(() => {
    const off = onLiveNotification((n) => {
      setConnected(true);
      cb.current?.(n);
    });
    return off;
  }, []);
  return { connected };
}
