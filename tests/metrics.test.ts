import { describe, expect, it } from "vitest";
import { byAgency, coverageByOwner, riskFor, sumValue, winRate } from "@/lib/metrics";
import type { MetricOpp } from "@/lib/metrics";

const now = new Date("2026-12-18T12:00:00Z");
const opp = (o: Partial<MetricOpp>): MetricOpp => ({
  id: Math.random().toString(36), title: "t", stage: "NEW", value: null, dueDate: null, createdAt: now, updatedAt: now,
  submittedAt: null, decidedAt: null, agencyId: "a", agencyName: "Agency A", probability: null, owners: [], ...o,
});

describe("metrics", () => {
  it("never treats an unknown value as $0", () => {
    const s = sumValue([opp({ value: 100 }), opp({ value: null })]);
    expect(s.total).toBe(100);
    expect(s.known).toBe(1);
  });
  it("computes one win rate from decided deals only", () => {
    const r = winRate([opp({ stage: "WON" }), opp({ stage: "LOST" }), opp({ stage: "LOST" }), opp({ stage: "PURSUING" })]);
    expect(r.rate).toBeCloseTo(1 / 3);
    expect(winRate([opp({ stage: "NEW" })]).rate).toBeNull();
  });
  it("explains every risk point", () => {
    const r = riskFor(opp({ stage: "PURSUING", dueDate: new Date("2026-12-01"), updatedAt: new Date("2026-10-01") }), now);
    expect(r.level).toBe("High");
    expect(r.reasons.map((x) => x.label)).toContain("Past due, not submitted");
    expect(r.reasons.map((x) => x.label)).toContain("No owner");
  });
  it("counts unassigned work and capacity without NaN", () => {
    const c = coverageByOwner([opp({ stage: "STRATEGY" }), opp({ stage: "STRATEGY", owners: [{ id: "m1", name: "A", isLead: true }] })], [{ id: "m1", name: "A", capacity: 0 }], now);
    expect(c[0].name).toBe("Unassigned");
    expect(c.every((x) => Number.isFinite(x.active))).toBe(true);
  });
  it("groups by agency with win rates", () => {
    const a = byAgency([opp({ stage: "WON" }), opp({ stage: "LOST" })]);
    expect(a[0].winRate).toBe(0.5);
  });
});
