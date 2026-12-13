"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthGate } from "@/components/auth-gate";
import { api, useApi, timeAgo, onNotificationsChanged } from "@/lib/api";
import { ErrorBox } from "@/components/states";
import { levelLabel } from "@/lib/levels";
import { hrefFor } from "@/lib/notification-links";

// Notification inbox: the live (unread) items up top; everything already
// read collapses into its own "Earlier notifications" section at the bottom
// (user call — marked-read items move down there).

export default function NotificationsPage() {
  return <AuthGate><Inbox /></AuthGate>;
}

function Inbox() {
  const { data, refresh } = useApi<any>("/api/notifications");
  const all = data?.notifications || [];
  const unread = all.filter((n: any) => n.status === "unread");
  const read = all.filter((n: any) => n.status !== "unread");
  const [busy, setBusy] = useState<string | null>(null);
  const [showEarlier, setShowEarlier] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  // keep this inbox in sync when a notification is marked read elsewhere
  // (header bell dropdown) — same event the bell listens to
  useEffect(() => onNotificationsChanged(refresh), [refresh]);

  // a failed mutation used to reject with no handler: an "Uncaught (in
  // promise)" in the console and a button that silently un-busied as if
  // it had worked. Surface it like every other page does.
  async function markRead(id: string) {
    setBusy(id);
    setActionError(null);
    try {
      await api(`/api/notifications/${id}/read`, { method: "POST" });
      refresh();
    } catch (e: any) {
      setActionError(e?.message || "could not mark as read");
    } finally { setBusy(null); }
  }

  // QA round 2: clear the whole unread batch in one click
  const [markingAll, setMarkingAll] = useState(false);
  async function markAll() {
    setMarkingAll(true);
    setActionError(null);
    try {
      await api("/api/notifications/read-all", { method: "POST" });
      refresh();
    } catch (e: any) {
      setActionError(e?.message || "could not mark all as read");
    } finally { setMarkingAll(false); }
  }

  return (
    <main className="max-w-3xl mx-auto px-6 py-10">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <h1 className="t-heading-lg">Notifications</h1>
          <p className="t-body-md text-ink-subdued mt-1">review required · publish results · provider health · budgets · jobs</p>
        </div>
        <div className="flex items-center gap-3">
          {unread.length > 0 && <span className="chip chip-warn">{unread.length} new</span>}
          {unread.length > 1 && (
            <button className="btn-secondary" disabled={markingAll} onClick={markAll}>
              {markingAll ? "Marking…" : "Mark all as read"}
            </button>
          )}
        </div>
      </div>

      <div className="mt-4">
        <ErrorBox error={actionError} onRetry={refresh} />
      </div>

      {all.length === 0 ? (
        <div className="card p-10 text-center mt-8">
          <p className="t-body-lg text-on-canvas-subdued">Inbox zero.</p>
          <p className="t-caption mt-1">Notifications arrive when videos need review, publishes land or fail, providers fail, or budgets hit thresholds.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3 mt-8">
          {unread.map((n: any) => <Row key={n.id} n={n} busy={busy === n.id} onRead={() => markRead(n.id)} />)}
          {unread.length === 0 && (
            <div className="card p-8 text-center">
              <p className="t-body-md text-on-canvas-subdued">You're all caught up.</p>
              <p className="t-caption mt-1">New notifications appear here — the bell at the top right shows the latest of them.</p>
            </div>
          )}
        </div>
      )}

      {read.length > 0 && (
        <section className="mt-10">
          <button
            className="flex items-center gap-2 t-caption text-ink-subdued uppercase tracking-wider hover:text-on-canvas-subdued"
            onClick={() => setShowEarlier(s => !s)}
            aria-expanded={showEarlier}
          >
            <span>{showEarlier ? "▾" : "▸"}</span>
            Earlier notifications · {read.length}
          </button>
          {showEarlier && (
            <div className="flex flex-col gap-2 mt-4 opacity-60">
              {read.map((n: any) => <Row key={n.id} n={n} compact />)}
            </div>
          )}
        </section>
      )}
    </main>
  );
}

function Row({ n, busy, onRead, compact }: { n: any; busy?: boolean; onRead?: () => void; compact?: boolean }) {
  const target = hrefFor(n);
  return (
    <div className={`card ${compact ? "p-4" : "p-5"} ${n.status === "unread" ? "border-hairline-warm" : ""}`}>
      <div className="flex items-center gap-3 flex-wrap">
        {/* audit WE-06: the chip colour is a second channel, not the only
            one — the level is spelled out for anyone who cannot see it. */}
        <span
          className={`chip ${n.level === "error" ? "chip-error" : n.level === "warn" ? "chip-warn" : n.level === "success" ? "chip-ok" : ""}`}
        >
          <span className="sr-only">{levelLabel(n.level)}: </span>
          {String(n.type || "").replace(/_/g, " ")}
        </span>
        {n.channel_name ? (
          <span className="chip chip-lime">{n.channel_name}</span>
        ) : n.channel_id && (
          <Link href={`/channels/${n.channel_id}/overview`} className="t-caption a-lime">channel view →</Link>
        )}
        <span className="t-caption ml-auto">{timeAgo(n.created_at)}</span>
      </div>
      {target ? (
        <Link href={target} className="t-body-md text-white mt-2 block hover:text-primary">
          {n.title} <span className="t-caption a-lime ml-1">open →</span>
        </Link>
      ) : (
        <div className="t-body-md text-white mt-2">{n.title}</div>
      )}
      <div className="t-caption mt-1">{n.message}</div>
      {onRead && (
        <button className="btn-ghost mt-3" disabled={busy} onClick={onRead}>
          {busy ? "…" : "Mark read"}
        </button>
      )}
    </div>
  );
}
