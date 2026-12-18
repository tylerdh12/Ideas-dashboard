# Team workflow: how the dashboard runs day to day

This covers the features that came out of the IDEAS team meetings (Jul to Dec 2026) and what an
Admin sets up for them. Requirements and the decisions behind them are in the requirements doc
linked from the README.

## Stages and phases

Admins shape the stages on **Admin > Stages & reasons**: add, rename, recolor, reorder or remove
them (Tyler, Dec 18). Each stage "counts as" one of nine fixed categories (New, Under Review,
Strategy, Pursuing, Bid Prep, Submitted, Won, Lost, Archived). Reports, alerts, win rate and open
pipeline run on the category, so a stage called "Legal review" that counts as Bid Prep is treated
like Bid Prep everywhere. Rules:

- Keep at least one stage that counts as New, Won, Lost and Archived. The app moves deals there itself
  (intake, outcome notices, no-bid decisions).
- Removing a stage that has deals asks where to move them. Each move is written to the deal's history.
- Changing what a stage counts as updates the category of every deal in it.
- The pipeline board, filters, badges, the "Deals by stage" chart, CSV export and the Sheet mirror
  show the configured stages. The defaults are the original nine.

The proposal team's four phases are shown on top of the categories:

| Phase | Categories |
|---|---|
| Intake | New |
| Decision | Under Review, Strategy |
| Alignment | Pursuing |
| Submission | Bid Prep, Submitted |
| Closed | Won, Lost, Archived |

Where the government is in its process (RFI, Draft, Final, Negotiation, Evaluation) is a separate
field, "Solicitation phase", because it moves independently of our own stage.

Every notice is tracked, including ones we won't bid; a no-bid is archived with its reasons, so
leadership can see the whole market.

## Amendments and paired deals

- An IDEAS ID with a separated four-digit suffix (`HC101326RA207-0001`, `... A0001`, `...AMD0001`)
  is an amendment. It is attached to its parent deal, never added as a new deal. Its changes are
  listed on the parent's **Amendments & links** tab.
- If an amendment moves the due date out on a deal we said no-bid to, the deal is flagged
  **Re-review** and its owners are notified.
- Link two deals (by IDEAS ID or TSR) as **Paired** (primary and diverse path, tick "must win
  together") or **Related**.

## Bid decisions

- A no-bid needs at least one reason from the picklist. "Other" needs text. The list starts as
  Carrie's 12 reasons (agreed Nov 10); admins rename, add, reorder or retire reasons on
  **Admin > Stages & reasons**. A retired reason stays on deals that used it and in reports.
- A pursue needs a short rationale. Turning a pursue into a no-bid is recorded as a reversal.
- When a deal is pursued, the app creates its bid folders in Drive (`1 - Solicitation`,
  `2 - Author workspace`, `3 - Pricing`, `4 - Final submission`) and copies the templates listed in
  `BID_TEMPLATE_FILE_IDS`, using the deciding user's own Workspaces token.

## Tasks, dates and alerts

- Each deal has tasks (who, what, by when). **Tasks** in the sidebar lists everyone's open tasks;
  the opportunity list shows each deal's next action.
- Deals carry the proposal due date plus internal due and legal review dates.
- **Admin > Alert rules & emails** sets how many days a deal may sit in each stage before it is
  flagged (New included), when to remind about sales acknowledgment, when to warn before internal
  dates, and when to chase an award. The Alerts page and the daily digest use these rules.

## Hand-offs to Sales and Contracts

- On a deal's **Sales & hand-off** tab, "Draft email to Sales/Contracts" creates a Gmail draft in
  your own mailbox from the template an Admin keeps under **Alert rules & emails**. You check it and
  press send in Gmail. Drafting the Sales email marks the deal "sent to sales" and starts the
  acknowledgment clock.
- Record the salesperson's answer (acknowledged or declined, with the reason) on the same tab.
- Store the CRM Opportunity ID and engagement script ID on the deal (needed when Dynamics goes live
  Jan 5). The list can filter on deals missing an Opportunity ID.

## Win/loss from email

Set `OUTCOME_MAILBOX_OWNER` to the dashboard user whose Gmail receives IDEAS award, loss and
cancellation notices, and `OUR_COMPANY_NAMES` to the names we bid under. Schedule
`POST /api/cron/outcomes` (Bearer `CRON_TOKEN`) a few times a day. Each notice found is matched to a
deal by IDEAS ID and listed under **Admin > Outcome inbox**; an Admin applies or dismisses it.
Nothing changes on a deal by itself.

## New-notice emails and notifications

- In **Profile**, anyone can opt in to an email (to themselves) when a new notice arrives.
- The bell in the header lists in-app notifications: added to or removed from a deal, an
  amendment on a deal you own, and so on.

## CUI

Mark a deal or a single document CUI when it holds Controlled Unclassified Information. The app
then keeps it out of AI, search by meaning, Drive copies and the Sheet mirror's title column.
Details in SECURITY.md.

People are warned in three places: a banner at the top of every page (once a day until dismissed),
the AI tab (AI stays off until the person ticks "This deal has no CUI", each visit), and the upload
form ("Contains CUI" box). The AI question box in the command menu reminds people not to type CUI.
Legal review of these rules is still to come; this is a working demo.

## Year-end closeout

On the opportunity list, **More filters > Closed in <year>** lists every deal decided that year,
ready to export to CSV.
