import { describe, expect, it } from "vitest";
import { mapColumns, parseDate, parseMoney, parseStage } from "@/lib/import";
import { csvSafe } from "@/lib/csv";
import { checkFile, cleanFileName } from "@/lib/file-check";
import { isPlaceholder, splitOwnerString } from "@/lib/owners";
import { extractDeal } from "@/lib/intake";

describe("tracker import parsing", () => {
  it("parses money and keeps blanks unknown", () => {
    expect(parseMoney("$1,250,000.50")).toBe(1250000.5);
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("TBD")).toBeNull();
  });
  it("rejects nonsense dates instead of guessing", () => {
    expect(parseDate("2026-07-27")?.getFullYear()).toBe(2026);
    expect(parseDate("Jul 27, 10")).toBeNull();
  });
  it("maps stages and columns by name", () => {
    expect(parseStage("Bid Prep")).toBe("BID_PREP");
    const c = mapColumns(["IDEAS ID", "Title", "Agency", "Response Due"]);
    expect(c.ideasId).toBe("IDEAS ID");
    expect(c.title).toBe("Title");
  });
  it("splits messy owner strings", () => {
    expect(splitOwnerString("Kevin/Luis S & Ana")).toEqual(expect.arrayContaining(["Kevin", "Luis S", "Ana"]));
    expect(isPlaceholder("TBD")).toBe(true);
  });
});

describe("CSV export", () => {
  it("neutralizes spreadsheet formulas", () => {
    for (const bad of ["=1+1", "+cmd", "-2+3", "@SUM(A1)"]) expect(String(csvSafe(bad)).startsWith("'")).toBe(true);
    expect(csvSafe("plain")).toBe("plain");
  });
});

describe("upload checks", () => {
  it("accepts a real PDF and rejects a disguised file", () => {
    expect(checkFile("a.pdf", new TextEncoder().encode("%PDF-1.7 hello")).ok).toBe(true);
    expect(checkFile("a.pdf", new TextEncoder().encode("MZ\x90\x00 not a pdf")).ok).toBe(false);
    expect(checkFile("a.exe", new TextEncoder().encode("MZ")).ok).toBe(false);
  });
  it("cleans file names", () => {
    expect(cleanFileName("../../etc/passwd")).not.toContain("/");
  });
});

describe("extension capture", () => {
  it("pulls the IDEAS identifier from the page", () => {
    const d = extractDeal({ url: "https://ideas.example.test/notice/1", title: "Notice", fields: { Title: "Provide 10GB service" }, text: "Solicitation HC101326RA207 is open" });
    expect(d.ideasId).toBe("HC101326RA207");
  });
});
