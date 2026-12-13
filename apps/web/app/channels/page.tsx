"use client";

import { AuthGate } from "@/components/auth-gate";
import { ChannelListBody } from "@/components/channel-list";

export default function ChannelsPage() {
  return (
    <AuthGate>
      <ChannelListBody />
    </AuthGate>
  );
}