import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import type { Stage } from "@/generated/prisma/enums";
import { cn } from "@/lib/format";
import { STAGE_META } from "@/lib/stages";

export function Card({ className, ...p }: ComponentProps<"div">) {
  return <div className={cn("rounded-xl border border-border bg-panel", className)} {...p} />;
}

export function CardHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-3">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-fg-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

const btn = {
  primary: "bg-accent text-accent-fg hover:opacity-90",
  secondary: "border border-border bg-panel hover:bg-muted",
  ghost: "hover:bg-muted",
  danger: "bg-red-600 text-white hover:bg-red-700",
};

export function Button({ variant = "secondary", className, ...p }: ComponentProps<"button"> & { variant?: keyof typeof btn }) {
  return (
    <button
      className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition disabled:opacity-50", btn[variant], className)}
      {...p}
    />
  );
}

export function LinkButton({ variant = "secondary", className, ...p }: ComponentProps<typeof Link> & { variant?: keyof typeof btn }) {
  return <Link className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition", btn[variant], className)} {...p} />;
}

export function Badge({ className, ...p }: ComponentProps<"span">) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs font-medium", className)} {...p} />;
}

export function StageBadge({ stage }: { stage: Stage }) {
  const m = STAGE_META[stage];
  return (
    <Badge>
      <span className={cn("size-1.5 rounded-full", m.dot)} />
      {m.label}
    </Badge>
  );
}

export function Stat({ label, value, sub, tone, icon, href }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "danger" | "warn" | "good"; icon?: ReactNode; href?: string }) {
  const body = (
    <Card className={cn("p-4 transition", href && "hover:border-fg-muted")}>
      <div className="flex items-center gap-2 text-xs font-medium text-fg-muted">
        {icon}
        {label}
      </div>
      <div className={cn("mt-2 text-2xl font-semibold tabular", tone === "danger" && "text-red-600 dark:text-red-400", tone === "warn" && "text-amber-600 dark:text-amber-400", tone === "good" && "text-green-600 dark:text-green-400")}>
        {value}
      </div>
      {sub && <div className="mt-1 text-xs text-fg-muted">{sub}</div>}
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="text-fg-muted">{children}</div>}
    </div>
  );
}

export const inputCls =
  "h-8 w-full rounded-md border border-border bg-panel px-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1 block text-xs font-medium text-fg-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-fg-muted">{hint}</span>}
    </label>
  );
}
