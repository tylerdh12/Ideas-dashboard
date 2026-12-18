import type { JsonSchema, ToolParam } from "../types.js";

/** Small builders so the catalog reads like the upstream docs. */
export const p = {
  str(description: string, extra: Partial<JsonSchema> = {}): JsonSchema {
    return { type: "string", description, ...extra };
  },
  int(description: string, extra: Partial<JsonSchema> = {}): JsonSchema {
    return { type: "integer", description, ...extra };
  },
  bool(description: string, extra: Partial<JsonSchema> = {}): JsonSchema {
    return { type: "boolean", description, ...extra };
  },
  strArray(description: string, extra: Partial<JsonSchema> = {}): JsonSchema {
    return { type: "array", items: { type: "string" }, description, ...extra };
  },
  /** 2-D array of cell values (rows of columns) for Sheets. */
  grid(description: string): JsonSchema {
    return {
      type: "array",
      description,
      items: { type: "array", items: {} as JsonSchema },
    };
  },
  isoDateTime(description: string): JsonSchema {
    return {
      type: "string",
      format: "date-time",
      description: `${description} ISO 8601 with timezone offset, e.g. 2026-09-10T14:00:00-04:00.`,
    };
  },
};

export function req(schema: JsonSchema, extra: Omit<ToolParam, "schema" | "required"> = {}): ToolParam {
  return { schema, required: true, ...extra };
}

export function opt(schema: JsonSchema, extra: Omit<ToolParam, "schema" | "required"> = {}): ToolParam {
  return { schema, required: false, ...extra };
}

export function truncate(value: unknown, max = 60): string {
  const s = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function list(value: unknown): string {
  return Array.isArray(value) ? value.join(", ") : String(value ?? "");
}
