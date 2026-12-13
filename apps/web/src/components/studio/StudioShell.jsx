"use client";

import { useState } from "react";
import { Link, useRouterState } from "@/lib/nav";
import { Menu, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import ChannelSwitcher from "@/components/studio/ChannelSwitcher";
import Sidebar, { Brand, NavList } from "@/components/studio/Sidebar";

export default function StudioShell({ children }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <div className="min-h-screen bg-background">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[380px] bg-[radial-gradient(70%_100%_at_50%_-20%,hsl(var(--primary)/0.10),transparent_75%)]"
      />
      <Sidebar />

      <div className="relative lg:pl-60">
        <header className="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur-xl">
          <div className="mx-auto flex h-14 w-full max-w-[1240px] items-center gap-2 px-4 lg:px-8">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 lg:hidden" aria-label="Open menu">
                  <Menu className="h-4 w-4" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 border-border bg-[hsl(var(--sidebar-background))] p-5">
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <Brand />
                <div className="mt-6">
                  <NavList onNavigate={() => setMenuOpen(false)} />
                </div>
              </SheetContent>
            </Sheet>

            <ChannelSwitcher />

            <div className="ml-auto flex items-center gap-2">
              <Button asChild size="sm" className="h-8 gap-1.5 text-[12.5px]">
                <Link to="/channels/new">
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">New channel</span>
                  <span className="sm:hidden">New</span>
                </Link>
              </Button>
              <span className="hidden h-7 w-7 items-center justify-center rounded-full border border-border bg-white/[0.03] text-[10.5px] font-medium text-muted-foreground sm:flex">
                OP
              </span>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1240px] px-4 pb-24 pt-8 lg:px-8">
          <div key={pathname} className="anim-page">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}