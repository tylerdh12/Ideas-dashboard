# Chrome extension ("IDEAS Saver")

## For the person using it

1. Click the IDEAS Saver icon in Chrome and press **Connect**. A dashboard tab opens and connects by itself.
2. Open any notice in IDEAS (signed in as usual).
3. Click the icon and press **Save this deal**. Leave "Also save the attached documents" ticked to bring the attachments too.
4. You'll see "Saved" with a link to the deal. It shows up in the Intake queue.

Nothing to type, no settings. The connection lasts 90 days; reconnect the same way.

## For the admin

```bash
DASHBOARD_URL=https://ideas.your-agency.gov pnpm extension:build
```

This writes `extension-dist/` and `ideas-dashboard-extension.zip` locked to that dashboard origin. Roll it out with Chrome Enterprise policy (`ExtensionInstallForcelist`, self-hosted or private Web Store listing) so people never install it by hand.

## How it stays safe

- It reads the page only when the person clicks, in their own signed-in session. It never stores or sends IDEAS credentials or cookies.
- Attachments are fetched from the same IDEAS origin only, up to 40 per notice and 50 MB each, then checked on the server (type by content, virus scan, size) before being stored encrypted.
- It sends to one dashboard origin fixed at build time, with a personal token (90 days, revocable in Profile, revoked automatically if the person is suspended).
- Only the dashboard origin can hand it a token (`externally_connectable` plus an origin check).

**Before rollout, confirm the IDEAS portal's terms of use allow saving notice data and attachments this way.**
