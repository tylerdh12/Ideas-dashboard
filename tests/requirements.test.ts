import { describe, expect, it } from "vitest";
import { buildAlerts } from "@/lib/alerts";
import { DEFAULT_ALERT_RULES, AlertRules } from "@/lib/alert-rules";
import { applyFilters } from "@/lib/filters";
import { parseIdeasId } from "@/lib/ideas-id";
import { bidNoBid, byLocation, intakeLag, intakeVolume, noBidReasonCounts, salesAckCounts } from "@/lib/metrics";
import type { MetricOpp } from "@/lib/metrics";
import { guessNoBidReasons, NO_BID_LABEL } from "@/lib/no-bid";
import { classifyOutcome, dayWindows } from "@/lib/outcome-mail";
import { fillTemplate, parseRecipients } from "@/lib/templates";

const now = new Date("2026-12-18T12:00:00");
const daysAgo = (n: number) => new Date(+now - n * 86_400_000);
type Opp = MetricOpp & Record<string, unknown>;
let n = 0;
const opp = (o: Partial<Opp>): Opp => ({
  id: `o${++n}`, title: `Deal ${n}`, stage: "NEW", value: null, dueDate: null, createdAt: now, updatedAt: now,
  submittedAt: null, decidedAt: null, agencyId: "a", agencyName: "Agency A", probability: null, owners: [], ...o,
});

describe("IDEAS IDs and amendments", () => {
  it("splits a separated amendment suffix from the base number", () => {
    expect(parseIdeasId("HC101326RA207-0001")).toEqual({ base: "HC101326RA207", amendment: 1 });
    expect(parseIdeasId("hc101326ra207 A0003")).toEqual({ base: "HC101326RA207", amendment: 3 });
    expect(parseIdeasId("HC101326RA207AMD0002")).toEqual({ base: "HC101326RA207", amendment: 2 });
  });
  it("treats -0000 as the base and never splits an unseparated number", () => {
    expect(parseIdeasId("HC101326RA207-0000")).toEqual({ base: "HC101326RA207", amendment: null });
    expect(parseIdeasId("HC101326RA2070001")).toEqual({ base: "HC101326RA2070001", amendment: null });
    expect(parseIdeasId("HC101326RA2071")).toEqual({ base: "HC101326RA2071", amendment: null });
  });
});

describe("no-bid reasons", () => {
  it("maps old free-text rationale to the standard list", () => {
    expect(guessNoBidReasons("Off-net, no fiber at the site")).toContain("OFF_NET_UNAVAILABLE");
    expect(guessNoBidReasons("Small business set-aside")).toEqual(["SMALL_BUSINESS_SET_ASIDE"]);
    expect(guessNoBidReasons("G-Invoicing required")).toContain("G_INVOICING");
    expect(guessNoBidReasons("")).toEqual([]);
  });
  it("counts each reason and the no-bids with none", () => {
    const r = noBidReasonCounts([
      opp({ decision: "NO_BID", noBidReasons: ["OCONUS", "LOW_PWIN"] }),
      opp({ decision: "NO_BID", noBidReasons: ["OCONUS"] }),
      opp({ decision: "NO_BID", noBidReasons: [] }),
      opp({ decision: "PURSUE", noBidReasons: ["OCONUS"] }),
    ], NO_BID_LABEL);
    expect(r.list[0]).toMatchObject({ key: "OCONUS", count: 2 });
    expect(r.unreasoned).toBe(1);
  });
  it("bid rate uses decisions, not stages, and counts reversals", () => {
    const b = bidNoBid([opp({ decision: "PURSUE" }), opp({ decision: "NO_BID", reversedToNoBid: true }), opp({ decision: "NO_BID" }), opp({})]);
    expect(b).toMatchObject({ pursue: 1, noBid: 2, undecided: 1, reversed: 1 });
    expect(b.bidRate).toBeCloseTo(1 / 3);
  });
});

describe("outcome emails", () => {
  it("reads a loss, a cancellation and the IDEAS ID", () => {
    expect(classifyOutcome("HC101326RA207: notice", "Your offer was not selected for award.")).toMatchObject({ ideasId: "HC101326RA207", result: "LOST" });
    expect(classifyOutcome("Solicitation cancelled", "HC101326RA207-0001 has been cancelled.").result).toBe("CANCELLED");
  });
  it("only calls a win when the awardee is one of our names", () => {
    const text = "Contract awarded to Example Networks Inc. for HC101326RA207.";
    expect(classifyOutcome("Award", text, ["Example Networks"]).result).toBe("WON");
    expect(classifyOutcome("Award", text, ["Other Co"]).result).toBe("LOST");
    expect(classifyOutcome("Award", text).result).toBe("AWARD_UNKNOWN");
    expect(classifyOutcome("Hello", "Lunch on Friday?").result).toBeNull();
  });
});

describe("email templates", () => {
  it("fills placeholders and never leaves raw braces", () => {
    expect(fillTemplate("{{ideasId}} due {{dueDate}} {{nope}}", { ideasId: "HC1", dueDate: "" })).toBe("HC1 due not set not set");
  });
  it("validates recipient lists", () => {
    expect(parseRecipients("a@example.com, b@example.com;c@example.com")).toHaveLength(3);
    expect(parseRecipients("a@example.com, not-an-email")).toBeNull();
    expect(parseRecipients("")).toEqual([]);
  });
});

describe("alert rules", () => {
  const rules = (o: Partial<AlertRules> = {}) => ({ ...DEFAULT_ALERT_RULES, ...o });
  const keys = (rows: Opp[], r = rules()) => buildAlerts(rows as never, [], now, r).map((a) => a.key.split(":")[0]);
  it("flags a New deal that sat past its stage limit, but not before", () => {
    expect(keys([opp({ stage: "NEW", updatedAt: daysAgo(6), stageSince: daysAgo(6), dueDate: daysAgo(-20) })])).toContain("stale");
    expect(keys([opp({ stage: "NEW", updatedAt: daysAgo(3), stageSince: daysAgo(3), dueDate: daysAgo(-20) })])).not.toContain("stale");
    expect(keys([opp({ stage: "NEW", updatedAt: daysAgo(6), stageSince: daysAgo(6), dueDate: daysAgo(-20) })], rules({ stageIdleDays: { ...DEFAULT_ALERT_RULES.stageIdleDays, NEW: 10 } }))).not.toContain("stale");
  });
  it("reminds about sales acknowledgment after the set days", () => {
    expect(keys([opp({ stage: "UNDER_REVIEW", salesAck: "PENDING", sentToSalesAt: daysAgo(4) })])).toContain("ack");
    expect(keys([opp({ stage: "UNDER_REVIEW", salesAck: "PENDING", sentToSalesAt: daysAgo(1) })])).not.toContain("ack");
    expect(keys([opp({ stage: "UNDER_REVIEW", salesAck: "ACKNOWLEDGED", sentToSalesAt: daysAgo(10) })])).not.toContain("ack");
  });
  it("warns about internal and legal dates, late tasks and re-review", () => {
    const k = keys([
      opp({ stage: "PURSUING", internalDueDate: daysAgo(-2), legalReviewDate: daysAgo(1) }),
      opp({ stage: "PURSUING", openTasks: [{ id: "t", title: "Price it", dueDate: daysAgo(2), owner: null }] }),
      opp({ stage: "ARCHIVED", needsReReview: true }),
    ]);
    expect(k.filter((x) => x === "internal")).toHaveLength(2);
    expect(k).toContain("task");
    expect(k).toContain("rereview");
  });
});

describe("leadership metrics and filters", () => {
  it("counts intake per day and per week", () => {
    const v = intakeVolume([opp({ createdAt: now }), opp({ createdAt: daysAgo(1) }), opp({ createdAt: daysAgo(40) })], now);
    expect(v.daily.at(-1)?.count).toBe(1);
    expect(v.daily.reduce((a, b) => a + b.count, 0)).toBe(2);
    expect(v.perDay7).toBeCloseTo(0.3);
  });
  it("measures release-to-dashboard and release-to-sales lag", () => {
    const l = intakeLag([opp({ rfpReleaseDate: daysAgo(10), createdAt: daysAgo(4), sentToSalesAt: daysAgo(2) })]);
    expect(l).toMatchObject({ releaseToSurfaced: 6, releaseToSales: 8 });
  });
  it("groups by base, then state", () => {
    const g = byLocation([opp({ locationBase: "Fort Example" }), opp({ locationBase: "Fort Example", stage: "WON" }), opp({ locationState: "VA" }), opp({})]);
    expect(g[0]).toMatchObject({ name: "Fort Example", total: 2, won: 1 });
    expect(g.map((x) => x.name)).toContain("VA (no base)");
    expect(salesAckCounts([opp({ salesAck: "PENDING" }), opp({ salesAck: "PENDING" })]).PENDING).toBe(2);
  });
  it("filters by Opportunity ID, sales follow-up, flags, dates and closeout year", () => {
    const rows = [
      opp({ ideasId: "A", tsrNumber: null, ownerRaw: null, crmOpportunityId: "OPP-1", salesAck: "PENDING", createdAt: daysAgo(5) }),
      opp({ ideasId: "B", tsrNumber: null, ownerRaw: null, crmOpportunityId: null, containsCui: true, createdAt: daysAgo(50), stage: "WON", decidedAt: new Date("2025-06-01") }),
    ];
    const ids = (f: Record<string, string>) => applyFilters(rows as never, f, now).map((r: { ideasId: string }) => r.ideasId);
    expect(ids({ crm: "has" })).toEqual(["A"]);
    expect(ids({ crm: "missing" })).toEqual(["B"]);
    expect(ids({ ack: "PENDING" })).toEqual(["A"]);
    expect(ids({ flag: "cui" })).toEqual(["B"]);
    expect(ids({ from: "2026-12-01" })).toEqual(["A"]);
    expect(ids({ closed: "2025" })).toEqual(["B"]);
  });
});

describe("outcome mailbox day windows", () => {
  it("splits newer_than into one-day after/before queries", () => {
    const w = dayWindows('newer_than:2d (award OR "no bid")', new Date("2026-12-18T15:00:00Z"));
    expect(w).toEqual([
      'after:2026/12/18 before:2026/12/19 (award OR "no bid")',
      'after:2026/12/17 before:2026/12/18 (award OR "no bid")',
      'after:2026/12/16 before:2026/12/17 (award OR "no bid")',
    ]);
  });
  it("defaults to 14 days", () => {
    expect(dayWindows("award", new Date("2026-01-01T00:00:00Z"))).toHaveLength(15);
  });
});

describe("configurable stages", () => {
  it("keeps the original nine by default and validates edits", async () => {
    const { DEFAULT_PIPELINE, PipelineStagesSchema } = await import("@/lib/stages");
    expect(DEFAULT_PIPELINE.map((s) => s.key)).toEqual(["NEW", "UNDER_REVIEW", "STRATEGY", "PURSUING", "BID_PREP", "SUBMITTED", "WON", "LOST", "ARCHIVED"]);
    const legal = { key: "LEGAL_REVIEW", label: "Legal review", color: "#14b8a6", kind: "BID_PREP" as const };
    expect(PipelineStagesSchema.safeParse([...DEFAULT_PIPELINE, legal]).success).toBe(true);
    expect(PipelineStagesSchema.safeParse(DEFAULT_PIPELINE.filter((s) => s.kind !== "WON")).success).toBe(false);
    expect(PipelineStagesSchema.safeParse([...DEFAULT_PIPELINE, { ...legal, key: "NEW" }]).success).toBe(false);
  });
  it("resolves a deal's stage and falls back when a stage is gone or its category changed", async () => {
    const { DEFAULT_PIPELINE, resolveStage, targetStage, stageKeyFrom } = await import("@/lib/stages");
    const list = [...DEFAULT_PIPELINE.filter((s) => s.key !== "STRATEGY"), { key: "LEGAL", label: "Legal", color: "#000000", kind: "BID_PREP" as const }];
    expect(resolveStage(list, "BID_PREP", "LEGAL").label).toBe("Legal");
    expect(resolveStage(list, "PURSUING", "LEGAL").key).toBe("PURSUING");
    expect(resolveStage(list, "STRATEGY", "STRATEGY").label).toBe("Strategy");
    expect(targetStage(list, "LEGAL")?.kind).toBe("BID_PREP");
    expect(targetStage(list, "WON")?.key).toBe("WON");
    expect(targetStage(list, "NOPE")).toBeNull();
    expect(stageKeyFrom("Legal review / 2")).toBe("LEGAL_REVIEW_2");
  });
  it("filters by a single configured stage or a category group", () => {
    const base = { tsrNumber: null, agencyId: null, agencyName: null, dueDate: null, owners: [], ownerRaw: null };
    const rows = [
      { ...base, ideasId: "A", title: "a", stage: "BID_PREP" as const, stageKey: "LEGAL" },
      { ...base, ideasId: "B", title: "b", stage: "BID_PREP" as const, stageKey: "BID_PREP" },
    ];
    expect(applyFilters(rows, { stage: "LEGAL" }).map((r) => r.ideasId)).toEqual(["A"]);
    expect(applyFilters(rows, { stage: "active" })).toHaveLength(2);
  });
});

describe("editable no-bid reasons", () => {
  it("requires Other and unique keys", async () => {
    const { DEFAULT_NO_BID_OPTIONS, NoBidOptionsSchema, labelsOf } = await import("@/lib/no-bid");
    expect(DEFAULT_NO_BID_OPTIONS).toHaveLength(13);
    expect(NoBidOptionsSchema.safeParse([...DEFAULT_NO_BID_OPTIONS, { key: "FUNDING", label: "No funding", active: true }]).success).toBe(true);
    expect(NoBidOptionsSchema.safeParse(DEFAULT_NO_BID_OPTIONS.filter((r) => r.key !== "OTHER")).success).toBe(false);
    expect(labelsOf([{ key: "LOW_PWIN", label: "Low win odds", active: false }]).LOW_PWIN).toBe("Low win odds");
  });
});
