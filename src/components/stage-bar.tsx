import Link from "next/link";
import type { PipelineStage } from "@/lib/stages";

/** One bar segment per configured stage, sized by how many deals are in it. */
export function StageBar({ items, hrefFor }: { items: { stage: PipelineStage; count: number }[]; hrefFor: (key: string) => string }) {
  const total = items.reduce((s, i) => s + i.count, 0) || 1;
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
        {items.filter((i) => i.count).map(({ stage: s, count }) => (
          <Link key={s.key} href={hrefFor(s.key)} title={`${s.label}: ${count}`} style={{ width: `${(count / total) * 100}%`, background: s.color }} className="h-full transition hover:opacity-80" />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {items.map(({ stage: s, count }) => (
          <Link key={s.key} href={hrefFor(s.key)} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <span className="size-2 rounded-full" style={{ background: s.color }} />
            {s.label} <span className="font-semibold text-foreground tabular">{count}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
