"use client";

import { Link } from "@/lib/nav";
import { ArrowUpRight } from "lucide-react";
import PageHeader from "@/components/studio/PageHeader";
import StatTile from "@/components/studio/StatTile";
import StatusPill from "@/components/studio/StatusPill";
import { useStudio } from "@/lib/studio/StudioProvider";
import { fmtMoney } from "@/lib/studio/format";
import { modeOf, monthlyCap, monthlySpend } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

function ReadinessPage() {
  const { state } = useStudio();

  const rows = state.channels.map((channel) => {
    const spend = monthlySpend(state, channel.id);
    const cap = monthlyCap(state, channel.id);
    const checks = [
      { label: "Visual engine", detail: `${channel.engineId} · ${channel.harnessId}`, ok: true },
      { label: "Script provider", detail: "Workspace default", ok: true },
      { label: "Narration provider", detail: "Workspace default", ok: true },
      {
        label: "Review gate",
        detail: channel.gates?.approvalRequired ? "Approval required before publish" : "Publishes after QA",
        ok: true,
      },
      { label: "Platform connection", detail: "Not connected in this prototype", ok: false },
      {
        label: "Budget headroom",
        detail: `${fmtMoney(spend, 0)} of ${fmtMoney(cap, 0)} this month`,
        ok: spend < cap,
      },
    ];
    return { channel, checks, ready: checks.every((c) => c.ok) };
  });

  const ready = rows.filter((r) => r.ready).length;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Checks"
        title="Readiness"
        description="What each channel still needs before it can publish without you."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label="Fully ready" value={ready} hint={`${rows.length} channels in the studio`} />
        <StatTile label="Need setup" value={rows.length - ready} tone="review" hint="Mostly the platform connection" />
        <StatTile
          label="Paused channels"
          value={state.channels.filter((c) => c.status === "paused").length}
          hint="Not producing on their own"
        />
      </div>

      <div className="space-y-4">
        {rows.map(({ channel, checks, ready: isReady }) => (
          <section key={channel.id} className="panel p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">{channel.name}</h2>
                <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                  {modeOf(channel.modeId)} · {channel.niche}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusPill status={channel.status} />
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10.5px] uppercase tracking-wider",
                    isReady
                      ? "bg-[hsl(var(--status-live)/0.1)] text-[hsl(var(--status-live))]"
                      : "bg-[hsl(var(--status-review)/0.12)] text-[hsl(var(--status-review))]",
                  )}
                >
                  {isReady ? "Ready" : "Needs setup"}
                </span>
              </div>
            </div>

            <ul className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {checks.map((check) => (
                <li key={check.label} className="flex items-start gap-2.5">
                  <span
                    className={cn(
                      "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                      check.ok ? "bg-[hsl(var(--status-live))]" : "bg-[hsl(var(--status-review))]",
                    )}
                  />
                  <div className="min-w-0">
                    <p className="text-[12px] text-foreground">{check.label}</p>
                    <p className="text-[10.5px] text-muted-foreground">{check.detail}</p>
                  </div>
                </li>
              ))}
            </ul>

            <Link
              to="/channels/$channelId/settings"
              params={{ channelId: channel.id }}
              className="mt-4 inline-flex items-center gap-1 text-[11.5px] text-[hsl(var(--primary))] hover:underline"
            >
              Open channel settings
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </section>
        ))}
      </div>
    </div>
  );
}
export default ReadinessPage;
