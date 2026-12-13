"use client";

import { useState } from "react";
import { api, useApi, fmtDateTime } from "@/lib/api";
import { Skeleton, ErrorBox, Empty } from "@/components/states";

// Backup & restore (plan §20.8): one POST dumps every table to a JSON file
// under data/backups; restore is transactional and snapshots first. The
// dump contains no secrets (webhook secrets and provider keys stay
// encrypted; the encryption key itself never travels). Admin-only.

export default function BackupPage() {
  const { data, refresh, loading, error } = useApi<any>("/api/admin/backups");
  const backups: any[] = data?.backups || [];

  const [backingUp, setBackingUp] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [restoreName, setRestoreName] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function runBackup() {
    setBackingUp(true);
    setActionError(null);
    setNote(null);
    try {
      const res = await api("/api/admin/backup", { method: "POST" });
      setNote(`Backup written: ${res.name}`);
      refresh();
    } catch (e: any) { setActionError(e.message); }
    finally { setBackingUp(false); }
  }

  async function doRestore() {
    if (!restoreName) return;
    setBackingUp(true);
    setActionError(null);
    setNote(null);
    try {
      const res = await api("/api/admin/restore", { method: "POST", body: JSON.stringify({ file: restoreName }) });
      setNote(`Restored ${Object.keys(res.restored || {}).length} table(s). A pre-restore snapshot was written first.`);
      setRestoreName(null);
      setConfirming(false);
      refresh();
    } catch (e: any) { setActionError(e.message); }
    finally { setBackingUp(false); }
  }

  return (
    <div>
      <h2 className="t-heading-md">Backup &amp; restore</h2>
      <p className="t-body-md text-ink-subdued mt-1 max-w-xl">
        A backup is one JSON file with every table. Secrets stay encrypted in the dump
        and the encryption key itself is never included. Restoring is transactional —
        a snapshot is taken first, and a failed restore leaves the database untouched.
      </p>

      <div className="mt-4"><ErrorBox error={error || actionError} onRetry={refresh} /></div>

      <div className="flex items-center gap-4 mt-6">
        <button className="btn-primary" disabled={backingUp} onClick={runBackup}>
          {backingUp ? "Working…" : "Write backup now"}
        </button>
        {note && <span className="t-caption text-ok">{note}</span>}
      </div>

      <div className="mt-8">
        {loading && backups.length === 0 ? (
          <Skeleton rows={3} />
        ) : backups.length === 0 ? (
          <Empty title="No backups yet" hint="Write one now — it lands under data/backups on the server." />
        ) : (
          <div className="card p-6">
            <table className="tbl">
              <thead><tr><th>File</th><th>Written</th><th>Size</th><th></th></tr></thead>
              <tbody>
                {backups.map((b: any) => (
                  <tr key={b.name}>
                    <td className="mono text-white">{b.name}</td>
                    <td className="t-caption">{fmtDateTime(b.createdAt)}</td>
                    <td className="mono">{b.bytes ? `${(b.bytes / 1024 / 1024).toFixed(1)} MB` : "—"}</td>
                    <td className="text-right">
                      <button
                        className="btn-ghost text-error"
                        disabled={backingUp}
                        onClick={() => { setRestoreName(b.name); setConfirming(true); }}
                      >
                        Restore
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {confirming && restoreName && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"
          onClick={() => { if (!backingUp) { setConfirming(false); setRestoreName(null); } }}>
          <div role="dialog" aria-modal="true" aria-label="Restore backup"
            className="card p-7 max-w-md w-full bg-canvas-deep"
            onClick={e => e.stopPropagation()}>
            <h3 className="t-heading-md">Restore this backup?</h3>
            <p className="t-body-md text-on-canvas-subdued mt-3">
              <code className="mono">{restoreName}</code> replaces the current database contents
              (a snapshot of the current state is written first). Anything that happened after
              this backup is lost. This cannot be undone by clicking Cancel later.
            </p>
            <div className="flex gap-3 mt-6 justify-end">
              <button className="btn-ghost" disabled={backingUp} onClick={() => { setConfirming(false); setRestoreName(null); }}>Cancel</button>
              <button className="btn-primary" disabled={backingUp} onClick={doRestore}>
                {backingUp ? "Restoring…" : "Restore"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
