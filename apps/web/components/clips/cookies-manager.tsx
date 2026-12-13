"use client";

import { useRef, useState } from "react";
import { api, timeAgo } from "@/lib/api";

// cookies.txt manager: status chip + upload + remove.
//
// Audit CS-U4: extracted from the 637-line Clip Studio page so the page is
// about the studio, not about one file input.

export function CookiesManager({ 
  channelId, 
  status, 
  onChanged 
}: { 
  channelId: string; 
  status: any; 
  onChanged: () => void 
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/clips/cookies?channelId=${encodeURIComponent(channelId)}`, {
        method: "POST",
        body: file,
        headers: { "content-type": "application/octet-stream" }
      });
      onChanged();
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/clips/cookies?channelId=${encodeURIComponent(channelId)}`, { method: "DELETE" });
      onChanged();
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(false); }
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span role="img" aria-label={status?.present ? "cookies present" : "cookies missing"} className={`inline-block w-2 h-2 rounded-full ${status?.present ? "bg-ok" : "bg-hairline-warm"}`} />
      <span className="t-caption">
        YouTube cookies:{" "}
        {status?.present ? (
          <span className="text-ok">
            in place{status.updatedAt ? ` · uploaded ${timeAgo(status.updatedAt)}` : ""}
          </span>
        ) : (
          <span className="text-ink-subdued">none — needed if YouTube bot-checks this server</span>
        )}
      </span>
      <input ref={inputRef} type="file" accept=".txt" className="hidden" onChange={upload} disabled={busy} />
      <button className="chip cursor-pointer" disabled={busy}
        onClick={() => status?.present ? remove() : inputRef.current?.click()}>
        {busy ? "…" : status?.present ? "remove" : "upload cookies.txt"}
      </button>
      {err && <span role="alert" className="t-caption text-error">{err}</span>}
    </div>
  );
}
