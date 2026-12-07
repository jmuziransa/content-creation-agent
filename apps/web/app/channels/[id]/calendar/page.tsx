"use client";

import { use } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { CalendarBody } from "@/components/channel-calendar";

export default function ChannelCalendarPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <ChannelShell key={id} channelId={id}>
        {channel => <CalendarBody channelId={id} channel={channel} />}
      </ChannelShell>
    </AuthGate>
  );
}
