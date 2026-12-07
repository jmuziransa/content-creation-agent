"use client";

import { use } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { AnalyticsBody } from "@/components/channel-analytics";

export default function ChannelAnalyticsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <ChannelShell channelId={id}>
        {channel => <AnalyticsBody channelId={id} />}
      </ChannelShell>
    </AuthGate>
  );
}
