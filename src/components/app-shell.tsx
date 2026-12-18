"use client";

import { CuiBanner } from "./cui-banner";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useState, type ReactNode } from "react";
import {
  Activity, BarChart3, ClipboardList, Database, KanbanSquare, LayoutDashboard, List, LogOut, Moon,
  Bell, BellDot, Menu, CheckSquare, Eye, MailCheck, SlidersHorizontal, HardDrive, Inbox, PanelLeft, Search, ShieldCheck, Sparkles, Sun, Target, Trophy, Users, Columns3 } from "lucide-react";
import { cn } from "@/lib/format";
import { CommandPalette } from "./command-palette";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./ui/sheet";

type Role = "VIEWER" | "EDITOR" | "ADMIN" | "DEVELOPER";
type NavItem = { href: string; label: string; icon: ReactNode; min?: Role };
const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Workspace",
    items: [
      { href: "/", label: "Overview", icon: <LayoutDashboard size={16} /> },
      { href: "/pipeline", label: "Pipeline", icon: <KanbanSquare size={16} /> },
      { href: "/opportunities", label: "Opportunities", icon: <List size={16} /> },
      { href: "/opportunities?stage=pursuits", label: "Pursuits", icon: <Target size={16} /> },
      { href: "/intake", label: "Intake queue", icon: <Inbox size={16} /> },
      { href: "/tasks", label: "Tasks", icon: <CheckSquare size={16} /> },
      { href: "/alerts", label: "Alerts", icon: <Bell size={16} /> },
      { href: "/search", label: "Search by meaning", icon: <Sparkles size={16} /> },
    ],
  },
  {
    section: "Reports",
    items: [
      { href: "/analytics", label: "Analytics", icon: <BarChart3 size={16} /> },
      { href: "/analytics?tab=winloss", label: "Win / Loss", icon: <Trophy size={16} /> },
      { href: "/risk", label: "Risk & Value", icon: <Activity size={16} /> },
    ],
  },
  {
    section: "Administration",
    items: [
      { href: "/admin/import", label: "Data Import", icon: <Database size={16} />, min: "ADMIN" },
      { href: "/admin/team", label: "Team & Owners", icon: <Users size={16} />, min: "ADMIN" },
      { href: "/admin/users", label: "Users & Access", icon: <ShieldCheck size={16} />, min: "ADMIN" },
      { href: "/admin/stages", label: "Stages & reasons", icon: <Columns3 size={16} />, min: "ADMIN" },
      { href: "/admin/settings", label: "Alert rules & emails", icon: <SlidersHorizontal size={16} />, min: "ADMIN" },
      { href: "/admin/outcomes", label: "Outcome inbox", icon: <MailCheck size={16} />, min: "ADMIN" },
      { href: "/admin/storage", label: "Storage & Jobs", icon: <HardDrive size={16} />, min: "ADMIN" },
      { href: "/admin/audit", label: "Audit Log", icon: <ClipboardList size={16} />, min: "ADMIN" },
      { href: "/admin/view-as", label: "View as user", icon: <Eye size={16} />, min: "DEVELOPER" },
    ],
  },
];
const RANK = { VIEWER: 0, EDITOR: 1, ADMIN: 2, DEVELOPER: 3 } as const;
const LABEL = { VIEWER: "Read-only", EDITOR: "User", ADMIN: "Admin", DEVELOPER: "Developer" } as const;

export function AppShell({
  user,
  aiEnabled,
  signOutAction,
  viewingAs,
  stopViewAsAction,
  unread = 0,
  children,
}: {
  user: { name: string | null; email: string; role: Role };
  aiEnabled: boolean;
  signOutAction: () => Promise<void>;
  viewingAs?: { by: string } | null;
  stopViewAsAction?: () => Promise<void>;
  unread?: number;
  children: ReactNode;
}) {
  const path = usePathname();
  const sp = useSearchParams();
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isActive = (href: string) => {
    const [p, q] = href.split("?");
    if (q) return path === p && sp.toString().includes(q);
    if (p === "/") return path === "/";
    return path.startsWith(p) && !(p === "/opportunities" && sp.get("stage") === "pursuits") && !(p === "/analytics" && sp.get("tab") === "winloss");
  };
  const [mobileOpen, setMobileOpen] = useState(false);
  const nav = (
    <nav aria-label="Main" className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
          {NAV.map((g) => {
            const items = g.items.filter((i) => !i.min || RANK[user.role] >= RANK[i.min]);
            if (!items.length) return null;
            return (
              <div key={g.section}>
                <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">{g.section}</div>
                {items.map((i) => (
                  <Link
                    key={i.href}
                    href={i.href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={isActive(i.href) ? "page" : undefined}
                    className={cn("flex items-center gap-2.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground", isActive(i.href) && "bg-muted font-medium text-foreground")}
                  >
                    {i.icon}
                    {i.label}
                  </Link>
                ))}
              </div>
            );
          })}
    </nav>
  );
  const initials = (user.name ?? user.email).split(/[\s@.]/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join("");

  return (
    <div className="flex min-h-screen">
      <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-card transition-all md:flex", collapsed ? "w-0 overflow-hidden border-r-0" : "w-60")}>
        <div className="flex items-center gap-2.5 px-4 py-4">
          <div className="grid size-8 place-items-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">ID</div>
          <div className="leading-tight">
            <div className="font-semibold">IDEAS Dashboard</div>
            <div className="text-xs text-muted-foreground">DITCO / EIS solicitations</div>
          </div>
        </div>
        {nav}
        <div className="border-t border-border p-3">
          <div className="flex items-center gap-2.5">
            <div className="grid size-8 place-items-center rounded-full bg-muted text-xs font-semibold">{initials}</div>
            <Link href="/profile" className="min-w-0 flex-1 rounded leading-tight hover:underline" title="Your profile, AI settings and extension">
              <div className="truncate font-medium">{user.name ?? user.email}</div>
              <div className="truncate text-xs text-muted-foreground">{LABEL[user.role]} · profile</div>
            </Link>
            <form action={signOutAction}>
              <button className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Sign out" title="Sign out">
                <LogOut size={15} />
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {viewingAs && (
          <div className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-amber-500 px-4 py-1.5 text-sm font-medium text-black">
            <span><Eye size={14} className="mr-1.5 inline" />Viewing as {user.name ?? user.email} ({LABEL[user.role]}). Read-only: changes are turned off. Every switch is in the audit log.</span>
            {stopViewAsAction && <form action={stopViewAsAction}><button className="rounded bg-black/15 px-2 py-0.5 hover:bg-black/25">Stop viewing as</button></form>}
          </div>
        )}
        <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b border-border bg-card/80 px-4 backdrop-blur">
          <button onClick={() => setMobileOpen(true)} className="rounded p-1.5 text-muted-foreground hover:bg-muted md:hidden" aria-label="Open menu">
            <Menu size={16} />
          </button>
          <button onClick={() => setCollapsed((c) => !c)} className="hidden rounded p-1.5 text-muted-foreground hover:bg-muted md:inline-flex" aria-label="Toggle sidebar" aria-expanded={!collapsed}>
            <PanelLeft size={16} />
          </button>
          <button
            onClick={() => setPaletteOpen(true)}
            className="ml-2 flex h-8 w-full max-w-sm items-center gap-2 rounded-md border border-border bg-background px-2.5 text-muted-foreground hover:border-muted-foreground"
          >
            <Search size={14} />
            <span className="flex-1 truncate text-left">Search deals, jump to a page{aiEnabled ? ", or ask a question" : ""}…</span>
            <kbd className="rounded border border-border px-1.5 text-[10px]">⌘K</kbd>
          </button>
          <div className="flex-1" />
          <Link href="/notifications" className="relative rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
            {unread ? <BellDot size={16} /> : <Bell size={16} />}
            {unread > 0 && <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">{unread > 99 ? "99+" : unread}</span>}
          </Link>
          <button
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            className="rounded p-1.5 text-muted-foreground hover:bg-muted"
            aria-label="Toggle dark mode"
          >
            <Sun size={16} className="hidden dark:block" /><Moon size={16} className="dark:hidden" />
          </button>
        </header>
        <CuiBanner />
        <main className="mx-auto w-full max-w-[1600px] flex-1 p-6">{children}</main>
      </div>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 gap-0 p-0">
          <SheetHeader>
            <SheetTitle>IDEAS Dashboard</SheetTitle>
            <SheetDescription>DITCO / EIS solicitations</SheetDescription>
          </SheetHeader>
          {nav}
        </SheetContent>
      </Sheet>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} aiEnabled={aiEnabled} />
    </div>
  );
}
