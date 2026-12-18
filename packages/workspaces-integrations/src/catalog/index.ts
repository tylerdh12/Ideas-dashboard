import type { ServiceDefinition, ServiceId, ToolDefinition } from "../types.js";
import { gdocs, gsheets, gslides } from "./docs-sheets-slides.js";
import { gdrive } from "./gdrive.js";
import { gcalendar, geminiNotes, gmail, gmeet } from "./gmail-calendar-meet-gemini.js";

/** Every service, in display order. */
export const SERVICES: readonly ServiceDefinition[] = [gdrive, gdocs, gsheets, gslides, gmail, gcalendar, gmeet, geminiNotes];

/** Every tool, flattened. */
export const TOOLS: readonly ToolDefinition[] = SERVICES.flatMap((s) => s.tools);

const byName = new Map(TOOLS.map((t) => [t.name, t]));

export function getTool(name: string): ToolDefinition | undefined {
  return byName.get(name);
}

export function getService(id: ServiceId): ServiceDefinition | undefined {
  return SERVICES.find((s) => s.id === id);
}

export { gdrive, gdocs, gsheets, gslides, gmail, gcalendar, gmeet, geminiNotes };
