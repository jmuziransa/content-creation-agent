"use client";

import { Check, ChevronsUpDown, Layers } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useStudio } from "@/lib/studio/StudioProvider";
import { modeOf, pendingReview } from "@/lib/studio/selectors";
import { initials } from "@/lib/studio/format";
import { cn } from "@/lib/utils";

export default function ChannelSwitcher() {
  const { state, activeChannelId, setActiveChannel } = useStudio();
  const active = state.channels.find((c) => c.id === activeChannelId);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex min-w-0 items-center gap-2.5 rounded-lg border border-border/80 bg-white/[0.02] py-1.5 pl-1.5 pr-2.5 text-left transition-colors hover:border-white/[0.14] hover:bg-white/[0.04]"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[hsl(var(--primary)/0.14)] text-[11px] font-semibold text-[hsl(var(--primary))]">
            {active ? initials(active.name) : <Layers className="h-3.5 w-3.5" />}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium leading-tight text-foreground">
              {active ? active.name : "All channels"}
            </span>
            <span className="block truncate text-[11px] leading-tight text-muted-foreground">
              {active ? modeOf(active.modeId) : `${state.channels.length} channels`}
            </span>
          </span>
          <ChevronsUpDown className="ml-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="label-caps">Working in</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => setActiveChannel("all")} className="gap-2.5 py-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-md border border-border bg-white/[0.03]">
            <Layers className="h-3 w-3 text-muted-foreground" />
          </span>
          <span className="flex-1">
            <span className="block text-[13px] text-foreground">All channels</span>
            <span className="block text-[11px] text-muted-foreground">Every screen, unscoped</span>
          </span>
          {activeChannelId === "all" && <Check className="h-3.5 w-3.5 text-[hsl(var(--primary))]" />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {state.channels.map((channel) => {
          const count = pendingReview(state, channel.id).length;
          return (
            <DropdownMenuItem
              key={channel.id}
              onSelect={() => setActiveChannel(channel.id)}
              className="gap-2.5 py-2"
            >
              <span
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-md text-[10px] font-semibold",
                  channel.status === "paused"
                    ? "bg-white/[0.04] text-muted-foreground"
                    : "bg-[hsl(var(--primary)/0.14)] text-[hsl(var(--primary))]",
                )}
              >
                {initials(channel.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] text-foreground">{channel.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {channel.niche} · {modeOf(channel.modeId)}
                </span>
              </span>
              {count > 0 && (
                <span className="num rounded-full bg-[hsl(var(--status-review)/0.14)] px-1.5 text-[10.5px] font-medium text-[hsl(var(--status-review))]">
                  {count}
                </span>
              )}
              {activeChannelId === channel.id && <Check className="h-3.5 w-3.5 text-[hsl(var(--primary))]" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}