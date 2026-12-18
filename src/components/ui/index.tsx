/**
 * App-level building blocks, composed from the shadcn/ui components in this folder
 * (button.tsx, card.tsx, badge.tsx, input.tsx, ...). Pages import from "@/components/ui";
 * the primitives can be imported directly when a page needs more control.
 */
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import type { Stage } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils";
import { STAGE_META, type PipelineStage } from "@/lib/stages";
import { Badge as UiBadge } from "./badge";
import { Button as UiButton, buttonVariants } from "./button";
import { Card as UiCard } from "./card";
import { inputVariants } from "./input";
import { tabsTriggerClass } from "./tabs-styles";

export { buttonVariants };

export function Card({ className, ...p }: ComponentProps<"div">) {
  return <UiCard className={className} {...p} />;
}

export function CardHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div data-slot="card-header" className="flex items-start justify-between gap-4 px-5 pt-4 pb-3">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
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
        {description && <p className="mt-1 text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Older variant names kept so call sites read naturally: primary, secondary, ghost, danger. */
const VARIANT = { primary: "default", secondary: "outline", ghost: "ghost", danger: "destructive" } as const;
type Variant = keyof typeof VARIANT;

export function Button({ variant = "secondary", size, ...p }: ComponentProps<"button"> & { variant?: Variant; size?: "default" | "sm" | "lg" | "icon" }) {
  return <UiButton variant={VARIANT[variant]} size={size} {...p} />;
}

export function LinkButton({ variant = "secondary", className, ...p }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={cn(buttonVariants({ variant: VARIANT[variant] }), className)} {...p} />;
}

export function Badge({ className, ...p }: ComponentProps<"span">) {
  return <UiBadge variant="outline" className={className} {...p} />;
}

/** Shows a configured stage (label and color an admin chose), or a stage category. */
export function StageBadge({ stage }: { stage: Stage | PipelineStage }) {
  const m = typeof stage === "string" ? STAGE_META[stage] : stage;
  return (
    <Badge>
      <span className="size-1.5 rounded-full" style={{ background: m.color }} aria-hidden />
      {m.label}
    </Badge>
  );
}

export function Stat({ label, value, sub, tone, icon, href }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "danger" | "warn" | "good"; icon?: ReactNode; href?: string }) {
  const body = (
    <Card className={cn("h-full p-4 transition", href && "hover:border-muted-foreground")}>
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className={cn("mt-2 text-2xl font-semibold tabular", tone === "danger" && "text-red-600 dark:text-red-400", tone === "warn" && "text-amber-600 dark:text-amber-400", tone === "good" && "text-green-600 dark:text-green-400")}>
        {value}
      </div>
      {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
    </Card>
  );
  return href ? <Link href={href} className="rounded-xl focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">{body}</Link> : body;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="text-muted-foreground">{children}</div>}
    </div>
  );
}

/** Classes of the shadcn Input, for native <input>, <select> and <textarea> in server-action forms. */
export const inputCls = inputVariants;

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

/** URL-driven tabs styled like shadcn Tabs, so tabs work in server components and can be linked to. */
export function LinkTabs({ tabs, active, label, className }: { tabs: { key: string; label: ReactNode; href: string }[]; active: string; label: string; className?: string }) {
  return (
    <nav aria-label={label} className={cn("mb-4 flex max-w-full overflow-x-auto", className)}>
      <div className="inline-flex h-9 items-center rounded-lg bg-muted p-[3px] text-muted-foreground">
        {tabs.map((t) => (
          <Link key={t.key} href={t.href} scroll={false} aria-current={t.key === active ? "page" : undefined} data-state={t.key === active ? "active" : "inactive"} className={cn(tabsTriggerClass, "flex-none")}>
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
