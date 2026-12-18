# Horsehead Outlook and lead-channel discovery

Staging only. The Exchange service principal and recipient scope were configured on December 17, 2026. The scoped Mail.Read and Calendars.Read tests passed for contact@horseheadlakelodge.com. This alone does not establish API access or exclude separately consented tenant-wide Graph roles. Do not turn on outbound email, automatic booking, or import the live inbox.

## Setup and verification

1. In Enterprise Applications > Horsehead application > Permissions > Admin consent, review the granted permissions. Remove redundant unscoped Graph mailbox/calendar application grants only after verifying the exact app and approving the change. The scoped Exchange Application RBAC grants are additive with Entra grants.
2. In the project branch Preview environment only, set HORSEHEAD_GRAPH_TENANT_ID, HORSEHEAD_GRAPH_CLIENT_ID, HORSEHEAD_GRAPH_CLIENT_SECRET, HORSEHEAD_GRAPH_MAILBOX. Use the authorized app's secret VALUE, not its secret ID. Never commit the secret or paste it into logs.
3. Keep NEXT_PUBLIC_SITE_LIVE=false, NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE=false, HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS=false, HORSEHEAD_SEND_MODE=shadow and HORSEHEAD_SMS_MODE=shadow.
4. Redeploy Preview and open /operations/integrations as the named owner. Follow the Outlook discovery link. It retrieves folder/calendar metadata and explicitly checks mail and calendar denial against Scott's out-of-scope mailbox using an opaque ID-only request. Only 403 counts as denied; 200, 404, token errors and timeouts require review. This is not a tenant-wide proof.
5. Select a dedicated Horsehead inquiry folder and the authoritative venue calendar. Set HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID and HORSEHEAD_GRAPH_CALENDAR_ID to the exact returned IDs. Do not use the whole Inbox for automated ingestion. Configure HORSEHEAD_INBOX_START_AT only after a fresh test fixture is ready and owner agrees. Dedicated folder rules should use observed sender addresses and appropriate authentication evidence, not domain guesses.
6. Test a real, owner-approved example for each active lead source: source, sender, actual Reply-To, verified provider relay, thread linking, duplicate delivery, opt-out, human escalation, and whether provider permits replies by email. Keep staff review for ambiguous contacts. Never infer the person from a relay or email subject. Do not message historic leads.
7. Write/send are deliberately unavailable on Preview. Require separate scoped application permissions and owner approval before production email sending/calendar changes. Keep Hostaway and VenueX active until a controlled single-responder cutover.

## Existing evidence and channel decisions

December 4 VenueX historical export: website form 713, The Knot 689, WeddingWire 598, Eventective 72, public calendar 75, other 1 (2,148 total). These are historical CRM rows, not unique leads or channel revenue. Zola, Here Comes The Guide and Tripleseat had source flags but no corresponding exported rows; I Do Society notification is an observed subject rule, not a verified active account. Current staging contains no imported leads, so no actual provider sender addresses can be asserted.

| Channel | Recommended bridge | Pending manual input / provider proof |
|---|---|---|
| Website form | Native PMS, plus exact-sender old form routing | Verify delivery and fresh dedupe against existing live form |
| The Knot / WeddingWire | WeddingPro notification intake; keep provider inbox as reply authority unless supported email reply is verified. WeddingWire documents direct email reply mirrored into its inbox. | Confirm active storefronts, recipients, real headers/Reply-To and supported reply route. Avoid duplicate responders. |
| Eventective | Capture direct referrals and notification metadata; staff replies in provider inbox pending verification | Confirm account and subscription; distinguish direct referrals from competitive lead market. Do not auto-purchase or contact paid/locked leads. |
| Zola | Notification-to-staff review only; reply in approved marketplace flow | Check storefront and allowed integration; no automated off-platform reply. |
| Here Comes The Guide | Direct-venue inquiry intake where actual authenticated notification is verified | Check active listing, recipient and sender headers. |
| The I Do Society | Request provider-supported CRM delivery to an authenticated PMS intake endpoint; exact email notification as interim review | Ask Scott/agency if active and confirm supported CRM delivery contract, signature or auth, sample payload, retry and opt-out fields. Do not invent a webhook format. |
| Tripleseat | Only if active; provider documents OAuth API and lead-form submission endpoint, which does not establish inbound webhook support | Confirm current account and authorized read API. Prior audit indicated disconnected. No duplicate writes into a replacement CRM. |

Domain hints in intake.ts now route unverified marketplace-shaped emails to manual review rather than the generic responder. These hints are not allowlists. Zola remains staff review even for an allowlisted sender; vendor terms prohibit circumventing its platform.

Official references:
- https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac
- https://learn.microsoft.com/en-us/graph/api/user-list-mailfolders
- https://learn.microsoft.com/en-us/graph/api/mailfolder-list-childfolders
- https://learn.microsoft.com/en-us/graph/api/user-list-calendars
- https://weddingpro.zendesk.com/hc/en-us/articles/48647058078484-Managing-User-Permissions-on-WeddingPro
- https://vendorsupport.weddingwire.com/hc/en-us/articles/115003720143-Responding-to-a-Lead-from-your-WeddingWire-Email-Inbox
- https://support.eventective.com/hc/en-us/articles/40055753665812-Step-2-Understand-Referrals-vs-Leads
- https://www.zola.com/mobile/terms
- https://www.herecomestheguide.com/help/faq
- https://theidosociety.com/faq/
- https://support.tripleseat.com/hc/en-us/articles/41942861771543-API-Overview-Resources

## Three-folder staging intake
The owner verified scoped access to the contact mailbox and both Scott-mailbox denial tests on Dec 17, and approved the three existing Inbox children: Eventective, WebSite Leads, Wedding Pro. In Preview, the worker resolves exact paths, checks identity, scopes, the pinned Wedding Pro ID and selected calendar ID, then maintains independent cursor keys per folder. All paths must resolve uniquely before intake can run. A failed folder does not advance that folder's cursor. Other folders can complete. Immutable message IDs and shared receipts suppress reprocessing when mail moves between folders. Unverified or misplaced provider messages enter review; folder name alone never authorizes replies. The owner-only discovery page verifies a bounded ten-header sample per folder and one calendar-view page (no message bodies or event subjects) and records aggregate results in venue_integration_health. Inspect these results before setting HORSEHEAD_INBOX_START_AT to the approved fresh UTC start time; no historical messages are imported by discovery. Production retains the previous single-folder behavior until separately reviewed. Preview Graph writes remain blocked. Polling uses a 15-minute overlap and should be evaluated for delayed folder moves before live launch; no live cutover or mailbox rule changes are implied.

## Owner-controlled shadow capture and scheduled endpoint
After all read-only probes pass, the named owner can click **Enable shadow capture from now** on the Outlook page. The start is set from database UTC time, not a browser input. No additional Vercel start-date variable is needed; the existing variable remains compatible for previously configured staging installations. Pause overrides it. Restarting after pause starts from the new time; no backlog import. The owner can use **Poll all three folders now** and inspect per-folder import/review/ignored counters. The dedicated review list stores a limited subject, source, folder and received timestamp in the private operations activity log for items with no verified guest recipient. No mail body is shown in that queue. The dedicated `GET /api/venue/outlook-shadow` accepts the existing CRON_SECRET bearer only on the approved shadow Preview branch, returns aggregate status only, and never runs the AI/message job queue or writes to Graph. Schedule only after real hosted checks pass, using a trusted scheduler and any necessary project-scoped Vercel protection bypass stored securely. Do not enable a production cron or disable preview protection. 

### Exact ID selection in staging
The named owner already approved the three exact Inbox paths and the unique default business calendar. On an authenticated discovery page load, when no stored selection exists, the approved staging environment checks both out-of-scope denials, unique complete folder paths, the unique default contact calendar, three bounded header reads and the calendar view. Only if all pass does it pin their exact Graph IDs in `venue_state.outlook_preview_selection_v1`. This avoids screenshot transcription. The pin never activates intake, never overrides production variables, and is never silently replaced. Shadow polling rechecks all three pinned folder IDs, the calendar and both isolation controls; a rename/replacement or changed default requires review. Existing staging env IDs remain compatible when no verified pin exists. The general staging calendar reads use the pinned calendar once present. No Graph writes or live send modes are enabled.


## Preview-only schedule trial (Vercel Schedules Beta)
The hosted owner-enabled capture successfully polled all three folders on Dec 17 at 11:42 p.m. Central. The authorized CLI confirmed the Preview branch schedule listing works. The static schedule `horsehead-outlook-shadow` in `vercel.json` targets GET /api/venue/outlook-shadow every 15 minutes. Preview schedules start inactive; the endpoint verifies the existing CRON_SECRET bearer and requires the exact approved Preview branch and shadow configuration. The scheduler endpoint records `outlook_scheduler_last` only after authentication; manual polls do not write that key. This is evidence of endpoint invocation, not proof of recurring cadence. No additional secret, Graph write scope, production job or generic worker is needed.

After the staging deployment is ready, run these commands from the existing linked PowerShell directory:

```powershell
$branch = "feature/horsehead-staging-integration"
vercel schedules list --git-branch $branch --scope hometown-webs-projects
vercel schedules invoke horsehead-outlook-shadow --git-branch $branch --scope hometown-webs-projects
vercel schedules executions list horsehead-outlook-shadow --git-branch $branch --scope hometown-webs-projects
```

Only after the first invocation succeeds and its database health confirms all three folder checks, start a bounded test using `vercel schedules enable horsehead-outlook-shadow --git-branch $branch --for 2h --scope hometown-webs-projects`. Check executions and independent timestamps; disable with `vercel schedules disable horsehead-outlook-shadow --git-branch $branch --scope hometown-webs-projects`. Pause capture in the app also prevents future polling. If the Beta schedule is unavailable, invocation is blocked, or plan charges apply beyond existing approval, keep manual capture and investigate; do not disable Preview deployment protection. Remove the temporary static schedule from the PR before any production merge: production schedules can activate by default, and this route deliberately rejects production. A production scheduler requires a separately reviewed migration/cutover and single-responder authorization.
