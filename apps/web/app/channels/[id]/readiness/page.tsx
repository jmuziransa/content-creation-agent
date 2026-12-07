"use client";

import { use } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { useApi } from "@/lib/api";

export default function ChannelReadinessPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <ChannelShell key={id} channelId={id}>
        {channel => <ReadinessBody channelId={id} />}
      </ChannelShell>
    </AuthGate>
  );
}

function ReadinessBody({ channelId }: { channelId: string }) {
  const { data, loading, refresh } = useApi<any>(`/api/channels/${channelId}/readiness`);
  const checks = data?.checks || [];
  const allOk = checks.length > 0 && checks.every((c: any) => c.ok);

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h2 className="t-heading-md">Production readiness</h2>
          <p className="t-caption mt-1">Verified check of every provider, engine, format and platform before the channel runs on its own.</p>
        </div>
        <button className="btn-secondary" onClick={refresh} disabled={loading}>{loading ? "Checking…" : "Run verified check"}</button>
      </div>

      {checks.length > 0 && (
        <div className="card p-6 mt-6">
          <div className="flex items-center gap-3">
            <span className={`chip ${allOk ? "chip-ok" : "chip-warn"}`}>{allOk ? "READY" : "NOT READY"}</span>
            <span className="t-caption">{data?.status === "pass" ? "All checks green — scheduled generation can run." : "Fix the failing checks to activate automation."}</span>
          </div>
          <div className="mt-4 flex flex-col gap-2">
            {checks.map((c: any) => (
              <div key={c.name} className="flex items-center justify-between tile p-4">
                <span className="t-body-md text-white capitalize">{c.name}</span>
                <span className="flex items-center gap-3">
                  <span className="t-caption">{c.detail}</span>
                  <span className={`chip ${c.ok ? "chip-ok" : "chip-error"}`}>{c.ok ? "pass" : "fail"}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
