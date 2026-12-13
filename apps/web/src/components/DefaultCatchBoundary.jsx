"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";

// Ported from the TanStack export: ErrorComponent/useMatch/rootRouteId had
// no Next equivalent — the error renders directly and "Try again" reloads.
export function DefaultCatchBoundary({ error }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 py-24">
      <div className="text-center">
        <p className="text-[13px] uppercase tracking-widest text-muted-foreground">Something went wrong</p>
        <p className="mt-2 text-sm text-foreground">
          {error?.message ? String(error.message).slice(0, 300) : "An unexpected error occurred."}
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => window.location.reload()}>
          Try again
        </Button>
        <Button asChild>
          <Link href="/">Home</Link>
        </Button>
      </div>
    </div>
  );
}
