"use client";

import { useState } from "react";
import { CalendarDays, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/studio/PageHeader";
import StatusPill from "@/components/studio/StatusPill";
import { useStudio } from "@/lib/studio/StudioProvider";
import { fmtDateLong, fmtTime } from "@/lib/studio/format";
import { channelOf, inScope } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function CalendarPage() {
  const { state, activeChannelId, createJob, updateIdea } = useStudio();
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const todayIso = now.toISOString().slice(0, 10);

  const [selectedDay, setSelectedDay] = useState(todayIso);

  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const isoFor = (d) => `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

  const releases = inScope(state.productions, activeChannelId).filter(
    (p) => p.scheduledFor || p.publishedAt,
  );

  const byDay = new Map();
  releases.forEach((production) => {
    const iso = (production.scheduledFor || production.publishedAt).slice(0, 10);
    const list = byDay.get(iso) || [];
    list.push(production);
    byDay.set(iso, list);
  });

  const dayReleases = byDay.get(selectedDay) || [];
  const ideas = (state.ideas || []).filter(
    (idea) => activeChannelId === "all" || idea.channelId === activeChannelId,
  );

  const sendIdea = (idea) => {
    const channel = channelOf(state, idea.channelId);
    createJob({
      channelId: idea.channelId,
      topic: idea.title,
      modeId: channel?.modeId,
      format: "short",
    });
    updateIdea(idea.id, { status: "planned" });
    toast.success("Idea sent to production", { description: `${idea.title} is queued for ${channel?.name}.` });
  };

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Planning"
        title="Calendar & ideas"
        description="Everything scheduled in this scope, beside the backlog the operator and the radar keep filling."
      />

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <section className="panel p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-3.5 w-3.5 text-muted-foreground" />
              <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
                {new Date(Date.UTC(year, month, 1)).toLocaleDateString("en-US", {
                  month: "long",
                  year: "numeric",
                  timeZone: "UTC",
                })}
              </h2>
            </div>
            <span className="num text-[11px] text-muted-foreground">{releases.length} releases</span>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((day) => (
              <span key={day} className="pb-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                {day}
              </span>
            ))}
            {cells.map((day, i) => {
              if (!day) return <span key={`empty-${i}`} className="h-[76px] rounded-lg" />;
              const iso = isoFor(day);
              const dayItems = byDay.get(iso) || [];
              const isToday = iso === todayIso;
              const isSelected = iso === selectedDay;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelectedDay(iso)}
                  className={cn(
                    "flex h-[76px] flex-col gap-1 rounded-lg border p-1.5 text-left transition-colors",
                    isSelected
                      ? "border-[hsl(var(--primary)/0.5)] bg-[hsl(var(--primary)/0.08)]"
                      : "border-border/60 bg-white/[0.015] hover:border-white/[0.14]",
                  )}
                >
                  <span
                    className={cn(
                      "num text-[10.5px]",
                      isToday ? "font-semibold text-[hsl(var(--primary))]" : "text-muted-foreground",
                    )}
                  >
                    {day}
                  </span>
                  {dayItems.slice(0, 2).map((item) => (
                    <span
                      key={item.id}
                      className={cn(
                        "truncate rounded px-1 py-0.5 text-[9.5px]",
                        item.status === "published"
                          ? "bg-[hsl(var(--status-live)/0.14)] text-[hsl(var(--status-live))]"
                          : "bg-[hsl(var(--status-review)/0.14)] text-[hsl(var(--status-review))]",
                      )}
                    >
                      {item.title}
                    </span>
                  ))}
                  {dayItems.length > 2 && (
                    <span className="text-[9px] text-muted-foreground">+{dayItems.length - 2} more</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        <div className="space-y-6">
          <section className="panel p-5">
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
              {fmtDateLong(`${selectedDay}T12:00:00Z`)}
            </h2>
            <p className="mt-1 text-[11.5px] text-muted-foreground">
              {dayReleases.length === 0 ? "Nothing on this day." : `${dayReleases.length} release${dayReleases.length === 1 ? "" : "s"}.`}
            </p>
            <div className="mt-3 space-y-2.5">
              {dayReleases.map((production) => (
                <div key={production.id} className="rounded-lg border border-border/70 bg-white/[0.015] px-3 py-2.5">
                  <p className="line-clamp-2 text-[12px] font-medium text-foreground">{production.title}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px] text-muted-foreground">
                    <StatusPill status={production.status} dot={false} className="px-1.5 py-0 text-[9.5px]" />
                    <span className="num">{fmtTime(production.scheduledFor || production.publishedAt)}</span>
                    <span className="text-border">·</span>
                    <span className="truncate">{channelOf(state, production.channelId)?.name}</span>
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="panel overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4">
              <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">Idea backlog</h2>
              <span className="num text-[11px] text-muted-foreground">{ideas.length}</span>
            </div>
            <div className="divide-y divide-border/60 border-t border-border/70">
              {ideas.length === 0 && (
                <p className="px-5 py-6 text-[12px] text-muted-foreground">No ideas in this scope yet.</p>
              )}
              {ideas.map((idea) => (
                <div key={idea.id} className="px-5 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-medium text-foreground">{idea.title}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {idea.angle} · {channelOf(state, idea.channelId)?.name}
                      </p>
                    </div>
                    <span className="num shrink-0 text-[10.5px] text-muted-foreground">
                      {Math.round((idea.score || 0) * 100)}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{idea.source}</span>
                    {idea.status === "planned" ? (
                      <span className="text-[10.5px] text-[hsl(var(--status-live))]">Planned</span>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 gap-1 px-1.5 text-[11px] text-[hsl(var(--primary))]"
                        onClick={() => sendIdea(idea)}
                      >
                        <Send className="h-3 w-3" />
                        Send to production
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
export default CalendarPage;
