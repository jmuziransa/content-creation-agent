"use client";

import { useMemo, useState } from "react";
import { Link } from "@/lib/nav";
import { FileText, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import ContentDetail from "@/components/studio/content/ContentDetail";
import ContentRow from "@/components/studio/content/ContentRow";
import EmptyState from "@/components/studio/EmptyState";
import PageHeader from "@/components/studio/PageHeader";
import { inputClass } from "@/components/studio/wizard/Chips";
import { useStudio } from "@/lib/studio/StudioProvider";
import { rpmFor } from "@/lib/studio/analytics";
import { channelOf, inScope } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

const FILTERS = [
  { id: "all", label: "All", match: () => true },
  { id: "live", label: "Live", match: (p) => p.status === "published" },
  { id: "queued", label: "Queued", match: (p) => ["publish_queued", "scheduled"].includes(p.status) },
  { id: "review", label: "In review", match: (p) => p.status === "needs_review" },
  { id: "failed", label: "Failed", match: (p) => p.status === "failed" },
  { id: "rejected", label: "Rejected", match: (p) => p.status === "rejected" },
];

function ContentPage() {
  const { state, activeChannelId } = useStudio();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState(null);

  const scoped = inScope(state.productions, activeChannelId);
  const active = FILTERS.find((f) => f.id === filter) || FILTERS[0];

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.id, scoped.filter(f.match).length])),
    [scoped],
  );

  const items = scoped
    .filter(active.match)
    .filter((p) => {
      const needle = query.trim().toLowerCase();
      if (!needle) return true;
      const haystack = [
        p.title,
        p.packaging?.description,
        p.hook,
        ...(p.packaging?.hashtags || []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    })
    .sort((a, b) => new Date(b.publishedAt || b.scheduledFor || b.createdAt) - new Date(a.publishedAt || a.scheduledFor || a.createdAt));

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="Library"
        title="Content"
        description="Every title, description and hashtag the studio has produced, whether it is live, queued or still in review."
        actions={
          <Button asChild size="sm" className="h-8 gap-1.5 text-[12.5px]">
            <Link to="/create">
              <Plus className="h-3.5 w-3.5" />
              Create
            </Link>
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search titles, descriptions, hashtags"
            className={cn(inputClass, "pl-8")}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11.5px] transition-colors",
                filter === f.id
                  ? "border-[hsl(var(--primary)/0.45)] bg-[hsl(var(--primary)/0.12)] text-[hsl(var(--primary))]"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
              <span className="num ml-1.5 text-[10.5px] opacity-60">{counts[f.id]}</span>
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={query ? "Nothing matches that search" : "No content in this view"}
          body={
            query
              ? "Try a shorter phrase, or clear the search to see everything in scope."
              : "Content appears here the moment a channel produces it."
          }
          action={
            <Button asChild size="sm" variant="outline" className="h-8 text-[12.5px]">
              <Link to="/create">Create something</Link>
            </Button>
          }
        />
      ) : (
        <section className="panel divide-y divide-border/60">
          {items.map((production) => {
            const channel = channelOf(state, production.channelId);
            return (
              <ContentRow
                key={production.id}
                production={production}
                channel={channel}
                rpm={rpmFor(channel)}
                onOpen={() => setSelected(production)}
              />
            );
          })}
        </section>
      )}

      {selected && (
        <ContentDetail
          production={selected}
          channel={channelOf(state, selected.channelId)}
          rpm={rpmFor(channelOf(state, selected.channelId))}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
export default ContentPage;
