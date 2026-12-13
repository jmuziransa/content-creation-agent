"use client";

import { useStudio } from "@/lib/studio/StudioProvider";
import { useNavigate } from "@/lib/nav";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import ChannelCard from "@/components/studio/ChannelCard";
import EmptyState from "@/components/studio/EmptyState";
import PageHeader from "@/components/studio/PageHeader";
import { fmtDateLong } from "@/lib/studio/format";

// The /channels index the export linked to from the sidebar, the wizard and
// both channel pages but never shipped — rendered with the export's own
// orphaned ChannelCard, which was built for exactly this grid.
function ChannelsPage() {
  const { state, activeChannelId, setActiveChannel } = useStudio();
  const navigate = useNavigate();
  const channels = state.channels || [];

  return (
    <div className="space-y-10">
      <PageHeader
        eyebrow={fmtDateLong(new Date().toISOString())}
        title="Channels"
        description={`Every channel in the workspace, its spend against its cap, and what is waiting for review.${activeChannelId === "all" ? "" : ` Scoped to ${channels.find((c) => c.id === activeChannelId)?.name || "one channel"}.`}`}
        actions={
          <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 text-[12.5px]">
            <span onClick={() => navigate({ to: "/channels/new" })} className="flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              New channel
            </span>
          </Button>
        }
      />

      {channels.length === 0 ? (
        <EmptyState
          title="No channels yet"
          body="The wizard sets the mode, voice, cadence and guardrails in four steps."
          action={
            <Button size="sm" className="h-8 gap-1.5 text-[12.5px]" onClick={() => navigate({ to: "/channels/new" })}>
              <Plus className="h-3.5 w-3.5" />
              Open the wizard
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {channels.map((channel) => (
            <ChannelCard
              key={channel.id}
              channel={channel}
              state={state}
              onActivate={setActiveChannel}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default ChannelsPage;
