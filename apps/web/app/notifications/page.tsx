"use client";

import { useState } from "react";
import Link from "next/link";
import { AuthGate } from "@/components/auth-gate";
import { api, useApi, timeAgo } from "@/lib/api";

export default function NotificationsPage() {
  return <AuthGate><Inbox /></AuthGate>;
}

function Inbox() {
  const { data, refresh } = useApi<any>("/api/notifications");
  const list = data?.notifications || [];
  const [busy, setBusy] = useState<string | null>(null);

  async function markRead(id: string) {
    setBusy(id);
    try {
      await api(`/api/notifications/${id}/read`, { method: "POST" });
      refresh();
    } finally { setBusy(null); }
  }

  return (
    <main className="max-w-3xl mx-auto px-6 py-10">
      <h1 className="t-heading-lg">Notifications</h1>
      <p className="t-body-md text-[#8a8781] mt-1">review required · publish results · provider health · budgets · jobs</p>

      {list.length === 0 ? (
        <div className="card p-10 text-center mt-8">
          <p className="t-body-lg text-[#d9d9d9]">Inbox zero.</p>
          <p className="t-caption mt-1">Notifications arrive when videos need review, publishes land or fail, providers fail, or budgets hit thresholds.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3 mt-8">
          {list.map((n: any) => (
            <div key={n.id} className={`card p-5 ${n.status === "unread" ? "border-[#4d4a46]" : "opacity-60"}`}>
              <div className="flex items-center gap-3">
                <span className={`chip ${n.level === "error" ? "chip-error" : n.level === "warn" ? "chip-warn" : n.level === "success" ? "chip-ok" : ""}`}>
                  {n.type.replace(/_/g, " ")}
                </span>
                {n.channel_id && (
                  <Link href={`/channels/${n.channel_id}/overview`} className="t-caption a-lime">channel view →</Link>
                )}
                <span className="t-caption ml-auto">{timeAgo(n.created_at)}</span>
              </div>
              <div className="t-body-md text-white mt-2">{n.title}</div>
              <div className="t-caption mt-1">{n.message}</div>
              {n.status === "unread" && (
                <button className="btn-ghost mt-3" disabled={busy === n.id} onClick={() => markRead(n.id)}>
                  {busy === n.id ? "…" : "Mark read"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
