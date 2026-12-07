"use client";

import { use } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { ChannelOverviewBody } from "@/components/channel-overview";

export default function ChannelOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <ChannelShell key={id} channelId={id}>
        {channel => <ChannelOverviewBody channelId={id} channel={channel} />}
      </ChannelShell>
    </AuthGate>
  );
}
