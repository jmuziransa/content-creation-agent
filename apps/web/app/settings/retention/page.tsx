"use client";

import { useEffect, useState } from "react";
import { api, useApi } from "@/lib/api";
import { Skeleton, ErrorBox } from "@/components/states";

// Retention (worker-driven, app_settings-backed): how many days each
// subsystem keeps its rows before the retention sweep prunes them. The
// settings API already validated + persisted these keys; this is the
// screen the README always claimed existed. Writes go through
// PUT /api/settings, which only accepts the allowlisted retention keys.

const FIELDS: Array<[string, string, string]> = [
  ["retention.notifications_days", "Notifications", "Inbox items older than this are deleted by the nightly sweep."],
  ["retention.audit_days", "Audit log", "Admin actions kept for this many days. Keep it long enough to investigate."],
  ["retention.webhook_deliveries_days", "Webhook deliveries", "Delivery records (payloads, statuses) kept for this long."],
  ["retention.jobs_days", "Jobs (generation + queue)", "Finished job rows pruned after this many days."],
  ["retention.intermediate_artifacts_days", "Intermediate artifacts", "Run directories (segments, frames) removed this long after the run; final videos are never touched."]
];

export default function RetentionPage() {
  const { data, refresh, loading, error } = useApi<any>("/api/settings");
  const settings: Record<string, any> = data?.settings || {};

  const [draft, setDraft] = useState<Record<string, string>>({});
  const [original, setOriginal] = useState<Record<string, string>>({});
  // `data` is stable per fetch; reading its shape (not the object identity)
  // into local state once per response keeps the deps exhaustive without
  // re-running on every render's fresh object literal.
  const settingsStr = JSON.stringify(settings);
  useEffect(() => {
    const parsed = JSON.parse(settingsStr) as Record<string, any>;
    const o: Record<string, string> = {};
    for (const [key] of FIELDS) o[key] = String(parsed[key]?.value ?? "");
    setOriginal(o);
    setDraft(o);
  }, [settingsStr]);

  const [saved, setSaved] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const dirty = FIELDS.some(([key]) => draft[key] !== original[key]);

  async function save() {
    setSaving(true);
    setSaved(null);
    setActionError(null);
    try {
      const patch: Record<string, string> = {};
      for (const [key] of FIELDS) {
        if (draft[key] !== original[key]) patch[key] = draft[key];
      }
      await api("/api/settings", { method: "PUT", body: JSON.stringify(patch) });
      setSaved("Saved. The retention sweep on the next worker tick uses the new windows.");
      refresh();
    } catch (e: any) {
      setActionError(e.message);
    } finally { setSaving(false); }
  }

  return (
    <div>
      <h2 className="t-heading-md">Retention</h2>
      <p className="t-body-md text-ink-subdued mt-1 max-w-xl">
        How long each subsystem keeps its records. The retention worker prunes on its
        schedule; final videos and finished productions are never deleted by these
        windows. Admin-only — the same validation the API applies (positive whole days).
      </p>

      <div className="mt-4"><ErrorBox error={error || actionError} onRetry={refresh} /></div>

      {loading ? (
        <div className="card p-6 mt-6"><Skeleton rows={5} /></div>
      ) : (
        <div className="card p-6 mt-6">
          <div className="flex flex-col gap-5">
            {FIELDS.map(([key, label, hint]) => (
              <div key={key} className="tile p-4">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div className="min-w-0">
                    <span className="t-body-md text-white">{label}</span>
                    <p className="t-caption mt-0.5">{hint}</p>
                    <code className="mono t-caption text-ink-subdued">{key}</code>
                  </div>
                  <label className="flex items-center gap-2">
                    <input
                      className="field w-28"
                      type="number"
                      min="1"
                      step="1"
                      placeholder="default"
                      aria-label={`${label} retention in days`}
                      value={draft[key] ?? ""}
                      onChange={e => setDraft(d => ({ ...d, [key]: e.target.value }))}
                    />
                    <span className="t-caption">days</span>
                  </label>
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-4 mt-6">
            <button className="btn-primary" disabled={saving || !dirty} onClick={save}>
              {saving ? "Saving…" : "Save retention"}
            </button>
            {saved && <span className="t-caption text-ok">{saved}</span>}
            {dirty && !saved && <span className="t-caption">unsaved changes</span>}
          </div>
        </div>
      )}
    </div>
  );
}
