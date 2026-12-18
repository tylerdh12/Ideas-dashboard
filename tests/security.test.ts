import { describe, expect, it } from "vitest";
import { primaryEmailFrom } from "@/lib/workspaces";
import { assertAllowed, embedModelAllowed, modelAllowed } from "@/lib/ai/policy";
import { chunkText, cosine, fromBytes, toBytes } from "@/lib/ai/embeddings";
import { assertSafeBaseUrl } from "@/lib/ai/safe-url";

describe("Workspaces identity", () => {
  it("takes the email only from the single primary calendar", () => {
    expect(primaryEmailFrom({ calendars: [{ id: "x@group.calendar.google.com" }, { id: "Person@Agency.gov", primary: true }] })).toBe("person@agency.gov");
  });
  it("refuses to guess", () => {
    expect(primaryEmailFrom({ calendars: [{ id: "a@b.gov" }] })).toBeNull();
    expect(primaryEmailFrom({ items: [{ id: "primary", primary: true }] })).toBeNull();
    expect(primaryEmailFrom({ items: [{ id: "a@b.gov", primary: true }, { id: "c@d.gov", primary: true }] })).toBeNull();
  });
});

describe("AI model policy", () => {
  it("allows Gemini and refuses other models for deal data", () => {
    expect(modelAllowed("gemini-3.5-flash_standard-us")).toBe(true);
    expect(modelAllowed("claude-haiku-4-5")).toBe(false);
    expect(modelAllowed("gemma-3-27b")).toBe(false);
    expect(() => assertAllowed("workspaces", "bedrock-claude-haiku-4-5")).toThrow();
    expect(embedModelAllowed("text-embedding-005")).toBe(true);
    expect(embedModelAllowed("text-embedding-3-large")).toBe(false);
  });
});

describe("embeddings helpers", () => {
  it("round-trips vectors and scores similarity", () => {
    const v = fromBytes(toBytes([1, 0, 0]));
    expect(cosine(v, new Float32Array([1, 0, 0]))).toBeCloseTo(1);
    expect(cosine(v, new Float32Array([0, 1, 0]))).toBeCloseTo(0);
  });
  it("caps chunks", () => {
    expect(chunkText("a".repeat(200_000)).length).toBeLessThanOrEqual(40);
  });
});

describe("SSRF guard for custom AI endpoints", () => {
  it("blocks private, metadata and non-https URLs", async () => {
    await expect(assertSafeBaseUrl("http://example.com/v1")).rejects.toThrow();
    await expect(assertSafeBaseUrl("https://169.254.169.254/latest")).rejects.toThrow();
    await expect(assertSafeBaseUrl("https://10.0.0.5/v1")).rejects.toThrow();
    await expect(assertSafeBaseUrl("https://user:pw@example.com/v1")).rejects.toThrow();
  });
});
