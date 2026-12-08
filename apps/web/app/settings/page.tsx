"use client";

import Link from "next/link";
import { api, useApi } from "@/lib/api";

// Settings index — the "Settings" section itself. Channels carry their own
// model/engine + guardrails settings; this page holds the studio-wide
// defaults and quick links into every section.

const CARDS: Array<[string, string, string]> = [
  ["/settings/providers", "Providers", "Add and name multiple providers per capability — text, voice, image, video, music — and test them."],
  ["/settings/prompts", "Prompt registry", "The template library the engines draw from — organized per mode and stage."],
  ["/settings/readiness", "Readiness", "Verified check of every provider, engine, format and platform before a channel runs on its own."],
  ["/settings/users", "Users & access", "Roles, personal API tokens and invite links."],
  ["/settings/audit", "Audit log", "Every login, approval, publish and settings change."],
];

export default function SettingsPage() {
  const { data: me } = useApi<any>("/api/auth/me");
  const channelsQ = useApi<any>("/api/channels");
  const channels = channelsQ.data?.channels || [];
  const providerCount = channels.filter(() => true).length; // placeholder replaced below

  return (
    <div>
      <div className="flex items-end justify-between flex-wrap gap-4">
        <p className="t-body-md text-[#8a8781] max-w-xl">
          Studio-wide configuration. Channel-specific settings (model, engine, guardrails, formats)
          live in each channel's Settings tab.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-5 mt-8">
        {CARDS.map(([href, title, desc]) => (
          <Link key={href} href={href} className="card p-6 hover:border-[#4d4a46] block">
            <h3 className="t-body-lg text-white">{title}</h3>
            <p className="t-caption mt-2">{desc}</p>
          </Link>
        ))}
      </div>

      <div className="card p-6 mt-8">
        <h3 className="t-body-lg">Channels</h3>
        <p className="t-caption mt-2">{channels.length} channel{channels.length === 1 ? "" : "s"} configured. Open a channel to change its own settings.</p>
        <div className="flex flex-wrap gap-2 mt-4">
          {channels.map((c: any) => (
            <Link key={c.id} href={`/channels/${c.id}/settings`} className="chip hover:border-[#ccff00]">{c.name}</Link>
          ))}
        </div>
      </div>
    </div>
  );
}
