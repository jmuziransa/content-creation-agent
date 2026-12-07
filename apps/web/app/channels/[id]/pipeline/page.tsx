"use client";

import { use } from "react";
import { useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { ChannelShell } from "@/components/channel-shell";
import { PipelineBody } from "@/components/channel-pipeline";

export default function ChannelPipelinePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<any> }) {
  const { id } = use(params);
  const sp = use(searchParams || Promise.resolve({}));
  return (
    <AuthGate>
      <ChannelShell key={id} channelId={id}>
        {channel => <PipelineBody channelId={id} channel={channel} initialProduction={sp.production} />}
      </ChannelShell>
    </AuthGate>
  );
}
