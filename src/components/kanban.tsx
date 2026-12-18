"use client";

import { useOptimistic, useTransition } from "react";
import Link from "next/link";
import { DndContext, PointerSensor, KeyboardSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import type { Stage } from "@/generated/prisma/enums";
import { moveStage } from "@/app/actions/opportunity";
import { STAGE_META } from "@/lib/stages";
import { cn } from "@/lib/format";

export type Card = { id: string; ideasId: string; title: string; stage: Stage; value: string; due: string; dueTone?: "danger" | "warn"; owners: string };

function DealCard({ c, disabled }: { c: Card; disabled: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: c.id, disabled });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cn("rounded-lg border border-border bg-card p-3 shadow-sm", !disabled && "cursor-grab", isDragging && "z-10 opacity-80 shadow-lg")}>
      <Link href={`/opportunities/${c.id}`} className="line-clamp-2 font-medium hover:underline" onPointerDown={(e) => e.stopPropagation()}>{c.title}</Link>
      <div className="mt-1 font-mono text-[11px] text-muted-foreground">{c.ideasId}</div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="tabular">{c.value}</span>
        <span className={cn(c.dueTone === "danger" ? "text-red-600" : c.dueTone === "warn" ? "text-amber-600" : "text-muted-foreground")}>{c.due}</span>
      </div>
      <div className={cn("mt-1 truncate text-xs", c.owners ? "text-muted-foreground" : "text-amber-600")}>{c.owners || "Unassigned"}</div>
    </div>
  );
}

function Column({ stage, cards, disabled, total }: { stage: Stage; cards: Card[]; disabled: boolean; total: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <div ref={setNodeRef} className={cn("flex w-72 shrink-0 flex-col rounded-xl border border-border bg-muted/40", isOver && "ring-2 ring-primary")}>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <span className={cn("size-2 rounded-full", STAGE_META[stage].dot)} />
        <span className="font-medium">{STAGE_META[stage].label}</span>
        <span className="text-xs text-muted-foreground">{cards.length}</span>
        <span className="ml-auto text-xs text-muted-foreground tabular">{total}</span>
      </div>
      <div className="flex max-h-[calc(100vh-260px)] flex-col gap-2 overflow-y-auto px-2 pb-2">
        {cards.map((c) => <DealCard key={c.id} c={c} disabled={disabled} />)}
        {!cards.length && <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">Drop here</div>}
      </div>
    </div>
  );
}

export function Kanban({ stages, cards, totals, canEdit }: { stages: Stage[]; cards: Card[]; totals: Record<string, string>; canEdit: boolean }) {
  const [, start] = useTransition();
  const [optimistic, move] = useOptimistic(cards, (state, m: { id: string; stage: Stage }) => state.map((c) => (c.id === m.id ? { ...c, stage: m.stage } : c)));
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
  const onDragEnd = (e: DragEndEvent) => {
    const to = e.over?.id as Stage | undefined;
    const card = optimistic.find((c) => c.id === e.active.id);
    if (!to || !card || card.stage === to) return;
    start(async () => { move({ id: card.id, stage: to }); await moveStage(card.id, to); });
  };
  return (
    <DndContext id="pipeline-board" sensors={sensors} onDragEnd={onDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-4">
        {stages.map((s) => <Column key={s} stage={s} cards={optimistic.filter((c) => c.stage === s)} disabled={!canEdit} total={totals[s] ?? ""} />)}
      </div>
    </DndContext>
  );
}
