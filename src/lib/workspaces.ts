import "server-only";
import { db } from "./db";
import { env } from "./env";

/**
 * Client for the N&T Workspaces "Integration Actions" API (Drive, Docs, Sheets, Slides, Gmail). Every call is made with the
 * acting user's own Workspaces token (Profile -> Integrations), so Drive enforces that person's own
 * permissions and every file shows who created it. Responses are {"success": true, ...} or
 * {"success": false, "error": "..."}; 404 = user hasn't connected Drive, 502 = Google rejected it.
 *
 * The API has no binary upload, so a captured PDF/DOCX is copied into Drive as a Google Doc holding
 * the document's extracted text plus a link to the original in the dashboard. That is what Gemini
 * reads. The original file stays in the app's own encrypted storage.
 */
export class WorkspacesError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

type Json = Record<string, unknown>;

export async function workspacesToken(userId: string) {
  const row = await db.userIntegration.findUnique({ where: { userId_kind: { userId, kind: "WORKSPACES_DRIVE" } } });
  return row?.tokenCipher ?? null; // decrypted by the db layer
}

const SERVICES: Record<string, string> = { gdrive: "Google Drive", gdocs: "Google Docs", gsheets: "Google Sheets", gslides: "Google Slides", gmail: "Gmail", gcalendar: "Google Calendar", gmeet: "Google Meet", gemini_notes: "Gemini Notes" };
const serviceName = (path: string) => SERVICES[path.split("/")[1] ?? ""] ?? "Google Workspace";

async function call(token: string, method: "GET" | "POST", path: string, body?: Json | URLSearchParams): Promise<Json> {
  if (!env.WORKSPACES_ACTIONS_URL) throw new WorkspacesError("WORKSPACES_ACTIONS_URL is not set", 500);
  const base = env.WORKSPACES_ACTIONS_URL.replace(/\/$/, "");
  const url = method === "GET" && body ? `${base}${path}?${body}` : `${base}${path}`;
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(method === "POST" ? { "content-type": "application/json" } : {}) },
    body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  const data = (await res.json().catch(() => ({}))) as Json;
  if (res.status === 401 || res.status === 403) throw new WorkspacesError("Your Workspaces token was rejected. Update it in Profile → Integrations.", res.status);
  if (res.status === 404) throw new WorkspacesError(`That Google service isn't connected in your Workspaces account (My Apps → ${serviceName(path)}).`, 404);
  if (!res.ok || data.success === false) throw new WorkspacesError(String(data.error ?? `${serviceName(path)} call failed (${res.status})`).slice(0, 500), res.status);
  return data;
}

/** The API's exact response fields aren't documented on the overview page, so read ids/links defensively. */
function pick(d: Json): { id: string; url: string | null } {
  const inner = (d.file ?? d.folder ?? d.doc ?? d.result ?? d.data ?? d) as Json;
  const id = (inner.id ?? inner.file_id ?? inner.fileId ?? inner.folder_id ?? inner.documentId ?? d.id ?? d.file_id) as string | undefined;
  const url = (inner.webViewLink ?? inner.url ?? inner.link ?? inner.web_view_link ?? d.url ?? d.webViewLink) as string | undefined;
  if (!id) throw new WorkspacesError("Drive answered without a file id", 502);
  return { id, url: url ?? null };
}

const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;
const docUrl = (id: string) => `https://docs.google.com/document/d/${encodeURIComponent(id)}/edit`;

export const workspacesDrive = {
  async verify(token: string) {
    await call(token, "GET", "/gdrive/folder", new URLSearchParams({ folder_id: env.GDRIVE_PARENT_FOLDER_ID ?? "root", limit: "1" }));
  },
  async createFolder(token: string, name: string, parentId: string) {
    const r = pick(await call(token, "POST", "/gdrive/folder/create", { name, parent_id: parentId }));
    return { id: r.id, url: r.url ?? folderUrl(r.id) };
  },
  async createDoc(token: string, title: string, content: string, folderId: string) {
    const r = pick(await call(token, "POST", "/gdrive/doc/create", { title, content, folder_id: folderId }));
    return { id: r.id, url: r.url ?? docUrl(r.id) };
  },
  /** Google Docs actions API: add text to the end of an existing Doc (e.g. a running deal log). */
  async appendDoc(token: string, documentId: string, text: string) {
    await call(token, "POST", "/gdocs/document/append", { document_id: documentId, text });
  },
  async trash(token: string, fileId: string) {
    await call(token, "POST", "/gdrive/trash", { file_id: fileId });
  },
  async copy(token: string, fileId: string, name: string, folderId: string) {
    const r = pick(await call(token, "POST", "/gdrive/copy", { file_id: fileId, name, folder_id: folderId }));
    return { id: r.id, url: r.url ?? docUrl(r.id) };
  },
};

/** Workspaces Sheets actions API. raw=true always: deal text is stored literally, never run as a formula. */
export const workspacesSheets = {
  async info(token: string, spreadsheetId: string) {
    return call(token, "GET", `/gsheets/spreadsheet/${encodeURIComponent(spreadsheetId)}`);
  },
  async read(token: string, spreadsheetId: string, range: string, maxRows = 20000): Promise<string[][]> {
    const d = await call(token, "GET", "/gsheets/values", new URLSearchParams({ spreadsheet_id: spreadsheetId, range, render: "unformatted", max_rows: String(maxRows) }));
    const v = (d.values ?? (d.data as Json | undefined)?.values ?? (d.result as Json | undefined)?.values) as unknown;
    if (Array.isArray(v)) return v as string[][];
    if (typeof d.csv === "string") return (d.csv as string).split(/\r?\n/).map((l) => [l.split(",")[0] ?? ""]);
    return [];
  },
  async update(token: string, spreadsheetId: string, range: string, values: (string | number)[][]) {
    await call(token, "POST", "/gsheets/values/update", { spreadsheet_id: spreadsheetId, range, values, raw: true });
  },
  async append(token: string, spreadsheetId: string, range: string, values: (string | number)[][]) {
    await call(token, "POST", "/gsheets/values/append", { spreadsheet_id: spreadsheetId, range, values, raw: true });
  },
  async addTab(token: string, spreadsheetId: string, title: string) {
    await call(token, "POST", "/gsheets/sheet/add", { spreadsheet_id: spreadsheetId, title });
  },
};

/** Workspaces Slides actions API: used to export reports (win/loss, coverage) as a deck. */
export const workspacesSlides = {
  async create(token: string, title: string) {
    return pick(await call(token, "POST", "/gslides/presentation", { title }));
  },
  async addSlide(token: string, presentationId: string, title: string, body: string, layout: "TITLE_AND_BODY" | "TITLE" | "TITLE_ONLY" | "SECTION_HEADER" = "TITLE_AND_BODY") {
    await call(token, "POST", "/gslides/slide", { presentation_id: presentationId, title, body, layout });
  },
  async move(token: string, fileId: string, newFolderId: string) {
    await call(token, "POST", "/gdrive/move", { file_id: fileId, new_folder_id: newFolderId });
  },
};

/**
 * Workspaces Gmail actions API. `send` only ever goes to the user's own address (opt-in digest and
 * new-notice emails). Hand-offs to Sales/Contracts are created as drafts the person reviews and sends.
 * `search`/`message` read the outcomes mailbox for award and no-bid notices.
 */
export type MailSummary = { id: string; subject: string; from: string; date: string | null; snippet: string };
const mailFrom = (m: Json): MailSummary => {
  const h = (m.headers ?? (m.payload as Json | undefined)?.headers ?? {}) as Json | { name: string; value: string }[];
  const header = (n: string) => Array.isArray(h) ? h.find((x) => x.name?.toLowerCase() === n)?.value : (h as Json)[n] as string | undefined;
  return {
    id: String(m.id ?? m.message_id ?? ""),
    subject: String(m.subject ?? header("subject") ?? ""),
    from: String(m.from ?? header("from") ?? ""),
    date: (m.date ?? header("date") ?? null) as string | null,
    snippet: String(m.snippet ?? m.body ?? m.text ?? "").slice(0, 4000),
  };
};
export const workspacesGmail = {
  async send(token: string, to: string, subject: string, body: string) {
    await call(token, "POST", "/gmail/send", { to, subject, body });
  },
  async draft(token: string, to: string, subject: string, body: string) {
    return pick(await call(token, "POST", "/gmail/draft", { to, subject, body }));
  },
  async search(token: string, q: string, limit = 50): Promise<MailSummary[]> {
    const d = await call(token, "GET", "/gmail/search", new URLSearchParams({ q, limit: String(Math.min(limit, 100)) }));
    const list = (d.messages ?? d.results ?? d.data ?? d.items ?? []) as Json[];
    return list.map(mailFrom).filter((m) => m.id);
  },
  async message(token: string, id: string): Promise<MailSummary> {
    const d = await call(token, "GET", `/gmail/message/${encodeURIComponent(id)}`);
    return mailFrom((d.message ?? d.data ?? d) as Json);
  },
};

/** Workspaces Calendar actions API: puts a deal's response deadline on the user's own calendar. No attendees are ever added. */
export const workspacesCalendar = {
  async create(token: string, ev: { summary: string; start: string; end: string; description: string }) {
    return pick(await call(token, "POST", "/gcalendar/event", { ...ev, calendar_id: "primary", attendees: [] }));
  },
  async update(token: string, eventId: string, ev: { summary?: string; start?: string; end?: string; description?: string }) {
    await call(token, "POST", `/gcalendar/event/${encodeURIComponent(eventId)}/update`, { ...ev, calendar_id: "primary" });
  },
  async remove(token: string, eventId: string) {
    await call(token, "POST", `/gcalendar/event/${encodeURIComponent(eventId)}/delete`, { calendar_id: "primary" });
  },
};

/** Workspaces Meet actions API: schedules a bid/no-bid review with a Meet link. */
export const workspacesMeet = {
  async schedule(token: string, m: { title: string; start: string; end: string; attendees: string[]; description: string }) {
    const d = await call(token, "POST", "/gmeet/scheduled", { ...m, calendar_id: "primary" });
    const inner = (d.event ?? d.data ?? d) as Json;
    return { url: (inner.meet_url ?? inner.hangoutLink ?? inner.meetUrl ?? inner.join_url ?? inner.htmlLink ?? null) as string | null };
  },
};

/** Workspaces Gemini Notes actions API: pull meeting notes about a deal into its record. */
export const workspacesGemini = {
  async listNotes(token: string, search: string, limit = 20): Promise<{ id: string; name: string; modified?: string }[]> {
    const d = await call(token, "GET", "/gemini_notes/notes", new URLSearchParams({ limit: String(Math.min(limit, 50)), search }));
    const list = (d.notes ?? d.files ?? d.data ?? d.results ?? []) as Json[];
    return list.map((n) => ({ id: String(n.id ?? n.file_id ?? ""), name: String(n.name ?? n.title ?? "Meeting notes"), modified: (n.modifiedTime ?? n.modified ?? n.created) as string | undefined })).filter((n) => n.id);
  },
  async noteContent(token: string, fileId: string): Promise<string> {
    const d = await call(token, "GET", `/gemini_notes/notes/${encodeURIComponent(fileId)}`);
    return String(d.content ?? d.text ?? (d.data as Json | undefined)?.content ?? "");
  },
};

/**
 * Identity: who does this Workspaces token belong to? Google makes the primary calendar's id the
 * account's own email address, and Workspaces issues the token to that signed-in Google account,
 * so the primary calendar id is the verified email. We never guess: no primary calendar, or an id
 * that isn't an email, means "unknown" and sign-in is refused.
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function primaryEmailFrom(d: Json): string | null {
  const lists = [d, d.calendars, d.items, d.data, d.result, (d.data as Json | undefined)?.items, (d.result as Json | undefined)?.items];
  const items = (lists.find(Array.isArray) ?? []) as Json[];
  const primary = items.filter((c) => c && (c.primary === true || c.is_primary === true || c.isPrimary === true));
  if (primary.length !== 1) return null;
  const id = String(primary[0].id ?? primary[0].calendar_id ?? primary[0].calendarId ?? "").trim().toLowerCase();
  return EMAIL.test(id) ? id : null;
}

export const workspacesIdentity = {
  async email(token: string): Promise<string> {
    const d = await call(token, "GET", "/gcalendar/calendars");
    const email = primaryEmailFrom(d);
    if (!email) throw new WorkspacesError("Couldn't confirm who this token belongs to. Connect Google Calendar in Workspaces (My Apps) and try again.", 422);
    return email;
  },
};
