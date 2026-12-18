import type { JsonSchema, ParamLocation, ToolDefinition, ToolParam } from "./types.js";

/** The tool's input as a JSON Schema object (what every model provider consumes). */
export function inputSchema(tool: ToolDefinition): JsonSchema & { type: "object"; properties: Record<string, JsonSchema>; required: string[] } {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  for (const [name, param] of Object.entries(tool.params)) {
    properties[name] = param.schema;
    if (param.required) required.push(name);
  }
  return { type: "object", properties, required, additionalProperties: false };
}

export function paramLocation(tool: ToolDefinition, name: string, param: ToolParam): ParamLocation {
  if (param.in) return param.in;
  if (tool.path.includes(`{${name}}`)) return "path";
  return tool.method === "GET" ? "query" : "body";
}

/**
 * Validate arguments against the tool's schema. Returns a list of human-readable
 * problems (empty when valid). Deliberately small: covers the subset the catalog uses.
 */
export function validateArgs(tool: ToolDefinition, args: unknown): string[] {
  if (args === undefined || args === null) args = {};
  if (typeof args !== "object" || Array.isArray(args)) return ["arguments must be an object"];
  const a = args as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of Object.keys(a)) {
    if (!(key in tool.params)) errors.push(`unknown argument "${key}"`);
  }
  for (const [name, param] of Object.entries(tool.params)) {
    const v = a[name];
    if (v === undefined || v === null) {
      if (param.required) errors.push(`missing required argument "${name}"`);
      continue;
    }
    errors.push(...validateValue(param.schema, v, name));
  }
  return errors;
}

function validateValue(schema: JsonSchema, v: unknown, path: string): string[] {
  const errs: string[] = [];
  switch (schema.type) {
    case "string":
      if (typeof v !== "string") return [`${path} must be a string`];
      if (schema.minLength !== undefined && v.length < schema.minLength) errs.push(`${path} must not be empty`);
      if (schema.maxLength !== undefined && v.length > schema.maxLength) errs.push(`${path} is too long`);
      if (schema.format === "date-time" && !ISO_DATETIME.test(v))
        errs.push(`${path} must be ISO 8601 with a timezone offset, e.g. 2026-09-10T14:00:00-04:00`);
      if (schema.format === "email" && !EMAIL.test(v)) errs.push(`${path} must be an email address`);
      break;
    case "integer":
    case "number":
      if (typeof v !== "number" || Number.isNaN(v)) return [`${path} must be a number`];
      if (schema.type === "integer" && !Number.isInteger(v)) errs.push(`${path} must be an integer`);
      if (schema.minimum !== undefined && v < schema.minimum) errs.push(`${path} must be >= ${schema.minimum}`);
      if (schema.maximum !== undefined && v > schema.maximum) errs.push(`${path} must be <= ${schema.maximum}`);
      break;
    case "boolean":
      if (typeof v !== "boolean") return [`${path} must be true or false`];
      break;
    case "array":
      if (!Array.isArray(v)) return [`${path} must be an array`];
      if (schema.minItems !== undefined && v.length < schema.minItems) errs.push(`${path} needs at least ${schema.minItems} item(s)`);
      if (schema.maxItems !== undefined && v.length > schema.maxItems) errs.push(`${path} allows at most ${schema.maxItems} items`);
      if (schema.items?.type) v.forEach((item, i) => errs.push(...validateValue(schema.items!, item, `${path}[${i}]`)));
      break;
    case "object":
      if (typeof v !== "object" || Array.isArray(v)) return [`${path} must be an object`];
      break;
  }
  if (schema.enum && !schema.enum.includes(v as string | number | boolean)) {
    errs.push(`${path} must be one of: ${schema.enum.join(", ")}`);
  }
  return errs;
}

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
