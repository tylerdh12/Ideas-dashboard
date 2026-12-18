import Link from "next/link";
import type { Stage } from "@/generated/prisma/enums";
import { STAGE_META, STAGES } from "@/lib/stages";

export function StageBar({ counts, hrefFor }: { counts: Record<Stage, { count: number }>; hrefFor: (s: Stage) => string }) {
  const total = STAGES.reduce((s, k) => s + counts[k].count, 0) || 1;
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
        {STAGES.filter((s) => counts[s].count).map((s) => (
          <Link key={s} href={hrefFor(s)} title={`${STAGE_META[s].label}: ${counts[s].count}`} style={{ width: `${(counts[s].count / total) * 100}%`, background: STAGE_META[s].color }} className="h-full transition hover:opacity-80" />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {STAGES.map((s) => (
          <Link key={s} href={hrefFor(s)} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <span className="size-2 rounded-full" style={{ background: STAGE_META[s].color }} />
            {STAGE_META[s].label} <span className="font-semibold text-foreground tabular">{counts[s].count}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
