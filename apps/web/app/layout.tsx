import type { Metadata } from "next";
import { EB_Garamond, Inter, Geist } from "next/font/google";
import "./globals.css";

const serif = EB_Garamond({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap"
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-inter",
  display: "swap"
});

const geist = Geist({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-geist",
  display: "swap"
});

export const metadata: Metadata = {
  title: "Content Creation Agent",
  description:
    "The self-hosted, mode-locked, multi-channel content studio. One console for every channel — script, voice, render, review and publish with your approval on every video."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${inter.variable} ${geist.variable}`}>
      <body>{children}</body>
    </html>
  );
}
