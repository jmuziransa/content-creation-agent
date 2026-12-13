"use client";

import { Link, useRouterState } from "@/lib/nav";
import {
  BarChart3,
  Bot,
  CalendarDays,
  FileText,
  Inbox,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Radar,
  Radio,
  Scissors,
  Settings as SettingsIcon,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import { useStudio } from "@/lib/studio/StudioProvider";
import { pendingReview } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

const GROUPS = [
  {
    label: "Workspace",
    items: [
      { to: "/", label: "Today", icon: LayoutDashboard, exact: true },
      { to: "/review", label: "Review", icon: Inbox },
      { to: "/content", label: "Content", icon: FileText },
      { to: "/pipeline", label: "Pipeline", icon: Workflow },
      { to: "/calendar", label: "Calendar & ideas", icon: CalendarDays },
      { to: "/operator", label: "AI operator", icon: Bot },
      { to: "/clips", label: "Clip Studio", icon: Scissors },
    ],
  },
  {
    label: "Insights",
    items: [
      { to: "/radar", label: "Outlier radar", icon: Radar },
      { to: "/analytics", label: "Analytics", icon: BarChart3 },
      { to: "/engagement", label: "Engagement", icon: MessageSquare },
    ],
  },
  {
    label: "Manage",
    items: [
      { to: "/channels", label: "Channels", icon: Radio, allOnly: true },
      { to: "/readiness", label: "Readiness", icon: ShieldCheck },
      { to: "/settings", label: "Settings", icon: SettingsIcon },
    ],
  },
];

export function NavList({ onNavigate }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { state, activeChannelId } = useStudio();
  const pending = pendingReview(state, activeChannelId).length;
  const outliers = (state.outliers || []).filter(
    (o) => activeChannelId === "all" || o.channelId === activeChannelId,
  ).length;

  const badgeFor = (item) => {
    if (item.to === "/review") return pending || null;
    if (item.to === "/radar") return outliers || null;
    if (item.to === "/channels") return state.channels.length || null;
    return null;
  };

  return (
    <div>
      <Link
        to="/create"
        onClick={onNavigate}
        className={cn(
          "mb-4 flex items-center gap-2 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-all duration-200",
          "bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] shadow-[0_6px_20px_-10px_hsl(var(--primary)/0.9)]",
          "hover:brightness-110 active:scale-[0.99]",
          pathname === "/create" && "ring-2 ring-[hsl(var(--primary)/0.4)] ring-offset-2 ring-offset-[hsl(var(--sidebar-background))]",
        )}
      >
        <Plus className="h-4 w-4 shrink-0" />
        <span className="flex-1">Create</span>
        <span className="text-[10.5px] font-normal opacity-70">video</span>
      </Link>

      {GROUPS.map((group) => {
        const items = group.items.filter((item) => !item.allOnly || activeChannelId === "all");
        if (items.length === 0) return null;
        return (
          <div key={group.label} className="mb-4">
            <p className="label-caps mb-1.5 px-3">{group.label}</p>
            <nav className="space-y-0.5">
              {items.map((item) => {
                const active = item.exact
                  ? pathname === item.to
                  : pathname === item.to || pathname.startsWith(`${item.to}/`);
                const badge = badgeFor(item);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={onNavigate}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] transition-colors duration-150",
                      active
                        ? "bg-white/[0.06] text-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))]"
                        : "text-muted-foreground hover:bg-white/[0.03] hover:text-foreground",
                    )}
                  >
                    <item.icon
                      className={cn(
                        "h-4 w-4 shrink-0 transition-colors",
                        active ? "text-[hsl(var(--primary))]" : "text-muted-foreground group-hover:text-foreground",
                      )}
                    />
                    <span className="flex-1">{item.label}</span>
                    {badge !== null && (
                      <span className="num rounded-full bg-white/[0.06] px-1.5 text-[10.5px] font-medium text-muted-foreground">
                        {badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>
        );
      })}
    </div>
  );
}

export function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="relative flex h-8 w-8 items-center justify-center rounded-[9px] border border-white/10 bg-[hsl(var(--primary)/0.16)]">
        <span className="h-2 w-2 rounded-[2px] bg-[hsl(var(--primary))]" />
        <span className="absolute inset-0 rounded-[9px] shadow-[0_0_20px_-6px_hsl(var(--primary)/0.9)]" />
      </span>
      <span className="leading-tight">
        <span className="block font-heading text-[13.5px] font-semibold tracking-[-0.01em] text-foreground">
          Content Studio
        </span>
        <span className="block text-[10.5px] text-muted-foreground">Control room</span>
      </span>
    </div>
  );
}

export default function Sidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-border/70 bg-[hsl(var(--sidebar-background))]/90 backdrop-blur-xl lg:flex">
      <div className="px-5 pb-5 pt-5">
        <Link to="/" className="block">
          <Brand />
        </Link>
      </div>
      <div className="flex-1 overflow-y-auto px-3">
        <NavList />
      </div>
      <div className="border-t border-border/70 p-4">
        <div className="flex items-center gap-2.5 px-1">
          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-white/[0.03] text-[10.5px] font-medium text-muted-foreground">
            OP
          </span>
          <div className="min-w-0">
            <p className="truncate text-[12px] text-foreground">Operator</p>
            <p className="truncate text-[10.5px] text-muted-foreground">Full access</p>
          </div>
          <span className="ml-auto flex items-center gap-1 text-[10px] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--status-live))]" />
            Auto
          </span>
        </div>
      </div>
    </aside>
  );
}