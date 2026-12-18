# N&T Workspaces integration

The app talks to Google only through the N&T Workspaces **Integration Actions API** (`WORKSPACES_ACTIONS_URL`, ending in `/api/actions`) and the **LLM gateway** (`WORKSPACES_LLM_URL`, ending in `/api/llm`). It never uses Google OAuth or Google APIs directly.

## Sign-in

The company SSO can't be connected to this app, so identity comes from Google through Workspaces:

1. The person pastes their Workspaces API token on the sign-in page.
2. The server calls `GET /gcalendar/calendars` with it. Google makes the primary calendar's id the account's own email, and Workspaces only issues the token to that signed-in Google account, so that email is the verified identity. No primary calendar, more than one, or an id that isn't an email means "unknown" and sign-in is refused.
3. The email must belong to an active user an admin invited, and (optionally) an allowed domain.
4. The token is stored encrypted and used for that person's own Google actions.
5. Every `AUTH_REVERIFY_MINUTES` (default 15) the token is checked again. Revoked, or now a different account: the session ends at once and the token is deleted. If Workspaces is unreachable, a 60-minute grace period applies, then access fails closed.

People need **Google Calendar** connected under My Apps in Workspaces for sign-in to work.

## What each service is used for

| Service | Used for | Whose token |
| --- | --- | --- |
| Drive / Docs | Per-deal folder under `GDRIVE_PARENT_FOLDER_ID`, a Google Doc copy of each document's text (for Gemini), saving AI outlines | The person who uploaded / clicked |
| Sheets | Live one-way mirror of deals (`SHEET_MIRROR_ID`) | `SHEET_MIRROR_OWNER`'s saved token |
| Slides | "Export to Google Slides" report from Analytics | The person who clicked |
| Gmail | Opt-in daily alert digest, sent only to the person's own address | Their own |
| Calendar | Response deadline on the person's own calendar (no attendees, ever) | Their own |
| Meet | Review meeting with the deal's owners, only when someone presses the button | The person who clicked |
| Gemini Notes | Find meeting notes mentioning the deal and import them as an encrypted note | Their own |

## Limits to know

- The Drive actions API has no binary upload, so original files stay in the app (encrypted in Postgres by default) and Drive gets a Google Doc with the extracted text and a link back.
- The Sheets actions API can't delete rows or protect ranges. Removed deals become blank rows, and a nightly reconcile rewrites the sheet. Treat the sheet as read-only; edits are overwritten.
- Background jobs retry 8 times with backoff, then show under Admin → Storage & Jobs with a Retry button.

## Shared integration package

`packages/workspaces-integrations` is a typed client plus MCP and function-calling tool registry for the same API (46 tools across all eight services). Full endpoint reference, OpenAPI spec and wiring guide: [docs/integrations/workspaces](integrations/workspaces/README.md). The app can adopt it by supplying `workspacesToken(userId)` as its token provider and `audit()` as its audit hook.
