import type { Metadata } from "next";
import "./globals.css";

// System font stacks instead of next/font/google (11 Dec 2026): the build
// fetched three Google Font CSS files at compile time, so every offline,
// firewalled or rate-limited build environment failed with
// "Cannot read properties of null (reading '1')" inside @next/font's
// loader — a network flake that looked like a code bug twice. Self-hosted
// deploys should not need fonts.googleapis.com to produce a build. The
// stacks below keep the same visual roles (serif display, Inter-ish UI,
// mono) with zero external requests.

export const metadata: Metadata = {
  title: "Content Creation Agent",
  description:
    "The self-hosted, mode-locked, multi-channel content studio. One console for every channel — script, voice, render, review and publish with your approval on every video."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className="[--font-serif:Georgia,'Times_New_Roman',serif] [--font-inter:ui-sans-serif,system-ui,-apple-system,'Segoe_UI',Roboto,'Helvetica_Neue',Arial,sans-serif] [--font-geist:ui-sans-serif,system-ui,-apple-system,'Segoe_UI',Roboto,sans-serif]"
    >
      <body>{children}</body>
    </html>
  );
}
