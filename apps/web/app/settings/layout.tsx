"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AuthGate } from "@/components/auth-gate";

// Settings layout: one place for the studio-wide configuration sections.
// Readiness moved in here from the channel pages (user call). Webhooks
// were dropped entirely.

const SECTIONS: Array<[string, string, string]> = [
  ["/settings", "Settings", "general channel defaults"],
  ["/settings/providers", "Providers", "text · tts · image · video · music"],
  ["/settings/prompts", "Prompt registry", "template library"],
  ["/settings/readiness", "Readiness", "verified channel checks"],
  ["/settings/users", "Users & access", "roles, tokens, invites"],
  ["/settings/audit", "Audit log", "who did what"]
];

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <AuthGate>
      <div className="border-b border-hairline bg-canvas-raised/40">
        <div className="max-w-5xl mx-auto px-6 pt-5">
          <h1 className="t-heading-md text-white">Settings</h1>
          <nav className="flex gap-1 mt-4 -mb-px overflow-x-auto">
            {SECTIONS.map(([href, label, hint]) => {
              const active = href === "/settings" ? pathname === "/settings" : pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  title={hint}
                  className={`px-4 py-2.5 rounded-t-lg t-body-md whitespace-nowrap border border-b-0 ${active ? "bg-canvas border-hairline text-white" : "border-transparent text-ink-subdued hover:text-on-canvas-subdued hover:bg-canvas-deep/60"}`}
                >
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
      <main className="max-w-5xl mx-auto px-6 py-8">{children}</main>
    </AuthGate>
  );
}
