"use client";

import { use } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { useApi, fmt } from "@/lib/api";

export default function ChannelGuardrailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <ChannelShell channelId={id}>
        {channel => <GuardrailsBody channelId={id} />}
      </ChannelShell>
    </AuthGate>
  );
}

function GuardrailsBody({ channelId }: { channelId: string }) {
  const { data } = useApi<any>(`/api/channels/${channelId}/guardrails`);
  const spend = data?.spend || [];
  const journal = data?.journal || [];
  const totalSpend = spend.reduce((a: number, s: any) => a + Number(s.spent || 0), 0);
  const cap = data?.monthlyBudgetCap;

  return (
    <div className="flex flex-col gap-8 max-w-4xl">
      {/* cost mode + budgets */}
      <div className="card p-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h2 className="t-heading-md">Cost guardrails</h2>
          <span className={`chip ${data?.costMode === "$0" ? "chip-lime" : "chip-ok"}`}>
            {data?.costMode === "$0" ? "$0 mode — paid calls refused" : "standard"}
          </span>
        </div>

        <div className="grid sm:grid-cols-3 gap-4 mt-5">
          <Stat label="Spend · 30d" value={`$${totalSpend.toFixed(2)}`} />
          <Stat label="Monthly cap" value={cap ? `$${cap}` : "none"} />
          <Stat label="Per-video cap" value={data?.perVideoCap ? `$${data.perVideoCap}` : "none"} />
        </div>

        {cap && (
          <div className="mt-5">
            <div className="flex justify-between t-caption">
              <span>budget use</span>
              <span className="mono">${totalSpend.toFixed(2)} / $${cap}</span>
            </div>
            <div className="h-2 mt-2 rounded-full bg-[#35322d] overflow-hidden">
              <div className={`h-full rounded-full ${totalSpend / cap > 0.8 ? "bg-[#ff6b5e]" : totalSpend / cap > 0.5 ? "bg-[#e8b35a]" : "bg-[#ccff00]"}`}
                style={{ width: `${Math.min(100, (totalSpend / cap) * 100)}%` }} />
            </div>
          </div>
        )}

        {/* spend by capability */}
        {spend.length > 0 && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
            {spend.map((s: any) => (
              <div key={s.capability} className="tile p-4">
                <div className="t-caption capitalize">{s.capability}</div>
                <div className="mono text-white mt-1">${Number(s.spent).toFixed(2)}</div>
                <div className="t-caption">{s.calls} calls</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* quality gates */}
      <div className="card p-6">
        <h2 className="t-heading-md">Quality & review gates</h2>
        <p className="t-caption mt-1">Autonomy never skips these — even in full-auto.</p>
        <div className="grid sm:grid-cols-2 gap-3 mt-4">
          {[
            ["approvalRequired", "Human approval before publish"],
            ["factReview", "Fact review (claims → sources)"],
            ["mediaRights", "Media rights confirmation"],
            ["aiDisclosure", `AI disclosure: ${data?.gates?.aiDisclosure || "auto"}`]
          ].map(([key, label]) => (
            <div key={key} className="tile p-4 flex items-center gap-3">
              <span className={`w-2 h-2 rounded-full ${data?.gates?.[key] ? "bg-[#9bd94e]" : "bg-[#4d4a46]"}`} />
              <span className="t-body-md text-[#d9d9d9]">{label}</span>
            </div>
          ))}
        </div>
        <div className="tile p-4 mt-4 flex items-center gap-3">
          <span className={`w-2 h-2 rounded-full ${data?.dryRun ? "bg-[#e8b35a]" : "bg-[#4d4a46]"}`} />
          <span className="t-body-md text-[#d9d9d9]">Dry-run publishing {data?.dryRun ? "ON — no real uploads" : "off"}</span>
        </div>
      </div>

      {/* cost journal */}
      <div className="card p-6">
        <h2 className="t-body-lg">Cost journal</h2>
        {journal.length === 0 ? (
          <p className="t-caption mt-2">No recorded calls yet. Every provider call lands here with its cost.</p>
        ) : (
          <table className="tbl mt-3">
            <thead><tr><th>Capability</th><th>Provider</th><th>Units</th><th>Cost</th><th>Note</th></tr></thead>
            <tbody>
              {journal.map((j: any) => (
                <tr key={j.created_at + j.capability}>
                  <td className="capitalize">{j.capability}</td>
                  <td className="text-white">{j.label || "—"}</td>
                  <td className="mono">{fmt(Number(j.units))}</td>
                  <td className="mono text-[#ccff00]">${Number(j.amount).toFixed(4)}</td>
                  <td className="t-caption">{j.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="tile p-4">
      <div className="t-caption">{label}</div>
      <div className="t-body-lg text-white mt-1">{value}</div>
    </div>
  );
}
