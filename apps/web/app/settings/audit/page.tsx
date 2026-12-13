"use client";

import { useMemo, useState } from "react";
import { useApi, fmtDateTime } from "@/lib/api";

// Audit log (admin). QA round 2: filter by action / user / date range,
// expand a row to see the full detail JSON, and export the current view as
// CSV or JSON — all client-side, the log is capped at 200 rows anyway.

export default function AuditPage() {
  return <Audit />;
}

function Audit() {
  const { data } = useApi<any>("/api/audit");
  const entries = useMemo(() => data?.entries || [], [data]);

  const [action, setAction] = useState("");
  const [user, setUser] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const actions = useMemo(() => {
    const list: string[] = entries.map((e: any) => String(e.action));
    return [...new Set(list)].sort();
  }, [entries]);
  const users = useMemo(() => {
    const list: string[] = entries.map((e: any) => String(e.user_email || "system"));
    return [...new Set(list)].sort();
  }, [entries]);

  const filtered = useMemo(() => entries.filter((e: any) => {
    if (action && e.action !== action) return false;
    if (user && (e.user_email || "system") !== user) return false;
    if (from && new Date(e.created_at) < new Date(from + "T00:00:00")) return false;
    if (to && new Date(e.created_at) > new Date(to + "T23:59:59")) return false;
    return true;
  }), [entries, action, user, from, to]);

  function download(kind: "csv" | "json") {
    const rows: Array<{ when: string; who: string; action: string; target: string; detail: string }> =
      filtered.map((e: any) => ({
        when: new Date(e.created_at).toISOString(),
        who: e.user_email || "system",
        action: e.action,
        target: `${e.target_type}:${e.target_id || ""}`,
        detail: typeof e.detail === "string" ? e.detail : JSON.stringify(e.detail || {})
      }));
    let blob: Blob;
    if (kind === "json") {
      blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
    } else {
      const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
      const head = "when,who,action,target,detail";
      const body = rows.map(r => [r.when, r.who, r.action, r.target, r.detail].map(esc).join(",")).join("\n");
      blob = new Blob([head + "\n" + body], { type: "text/csv" });
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.${kind}`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const hasFilters = Boolean(action || user || from || to);

  return (
    <div>
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <h2 className="t-heading-md">Audit log</h2>
          <p className="t-body-md text-ink-subdued mt-1">Who changed what — channels, modes, providers, approvals, publishes, users.</p>
        </div>
        {entries.length > 0 && (
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => download("csv")}>Export CSV</button>
            <button className="btn-secondary" onClick={() => download("json")}>Export JSON</button>
          </div>
        )}
      </div>

      {entries.length > 0 && (
        <div className="card p-4 mt-6 grid grid-cols-2 md:grid-cols-4 gap-3">
          <label className="flex flex-col gap-1">
            <span className="t-caption">Action</span>
            <select className="field" value={action} onChange={e => setAction(e.target.value)}>
              <option value="">all actions</option>
              {actions.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="t-caption">User</span>
            <select className="field" value={user} onChange={e => setUser(e.target.value)}>
              <option value="">all users</option>
              {users.map(u => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="t-caption">From</span>
            <input type="date" className="field" value={from} onChange={e => setFrom(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="t-caption">To</span>
            <input type="date" className="field" value={to} onChange={e => setTo(e.target.value)} />
          </label>
        </div>
      )}

      {hasFilters && (
        <p className="t-caption text-ink-subdued mt-4">
          {filtered.length} of {entries.length} entries
          <button className="a-lime ml-3" onClick={() => { setAction(""); setUser(""); setFrom(""); setTo(""); }}>clear filters</button>
        </p>
      )}

      {entries.length === 0 ? (
        <p className="t-caption mt-6">No audit entries yet — they appear as the studio is used.</p>
      ) : filtered.length === 0 ? (
        <p className="t-caption mt-6">No entries match these filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl mt-6">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead>
            <tbody>
              {filtered.map((e: any) => (
                <AuditRow key={e.id} e={e} expanded={expanded === e.id} onToggle={() => setExpanded(expanded === e.id ? null : e.id)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AuditRow({ e, expanded, onToggle }: { e: any; expanded: boolean; onToggle: () => void }) {
  const detail = e.detail || {};
  const summary = JSON.stringify(detail).slice(0, 90);
  const keys = Object.keys(detail);
  return (
    <>
      {/* keyboard-accessible expander: the row was click-only, so a keyboard
          user could never open a detail — the whole point of the view */}
      <tr className="cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        onClick={onToggle}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
        tabIndex={0}
        role="button"
        aria-expanded={expanded && keys.length > 0}
        title="click or press Enter to expand detail">
        <td className="t-caption">{fmtDateTime(e.created_at)}</td>
        <td className="text-white">{e.user_email || "system"}</td>
        <td><span className="chip">{e.action}</span></td>
        <td className="mono t-caption">{e.target_type}:{(e.target_id || "").slice(0, 14)}</td>
        <td className="t-caption max-w-64 truncate">
          {summary}
          {keys.length > 0 && <span className="text-ink-subdued ml-1">{expanded ? "▾" : "▸"}</span>}
        </td>
      </tr>
      {expanded && keys.length > 0 && (
        <tr>
          <td colSpan={5} className="bg-canvas-raised">
            <pre className="mono text-[11px] text-on-canvas-subdued p-4 overflow-x-auto whitespace-pre-wrap break-all">
              {JSON.stringify(detail, null, 2)}
            </pre>
          </td>
        </tr>
      )}
    </>
  );
}
