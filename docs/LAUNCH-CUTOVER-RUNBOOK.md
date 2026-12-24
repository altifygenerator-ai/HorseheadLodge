# Horsehead launch and rollback handoff (not an activation authorization)

Updated December 24, 2026. Staff shadow production is healthy, guest-facing launch is **on hold for Jake and Scott after New Year**. Do not publish the photo-first draft, switch DNS, alter mail routing, cancel Hostaway/VenueX, enable customer messages or charge guests from this checklist alone.

## Exact verified release snapshots

- Current PMS staff deployment: main `c4e8de0fa61d93f4bb4a8bc45526ce320cfe2ad7`; production /operations; named Scott sign-in and manager role verified. Generic staff account is disabled pending owner activation. Existing historical employee identity stays preserved.
- Guest-site draft: [PR 14](https://github.com/altifygenerator-ai/HorseheadLodge/pull/14), held unmerged at `13d9a6db1ad6500a4ed9eead1f917ebee6b78d44`. 96 restored gallery photos, original homepage hero, no visible photo descriptions; actual preview requires Vercel access. Client review PDF available privately to Jake. Draft and production are separate.
- Outlook/finance and existing transition feed health were verified at the last private check; actual synthetic AI classifier verified. No live guest test was sent.
- Source invoice, payment, and charge records were checked; unresolved allocation exceptions are kept in the private staff review list. Do not infer package allocation or create a live test charge.

## Release gates discovered in code review — do not bypass them

These are **not** simply environment variables to switch together.

| Gate | Current safe state / required engineering |
|---|---|
| `NEXT_PUBLIC_SITE_LIVE=false` and `NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE=false` | Legacy website stays in service and current public tour/dates links are VenueX and original date site. New public inquiry/tour routes redirect to contact unless enabled. Verify the released public site, original terms/media/redirects and security before approval; keep direct reservation links while the payment flow is not ready. |
| `HHL_STAFF_DESK=true` | **Current production limitation, addressed in held coexistence draft below:** `productionDesk()` in `src/lib/venue/access.ts` also requires site/automation false and email shadow. Flipping either public flag or email live would disable staff-specific routes and can deny activated invite accounts. Separate authenticated staff desk availability from shadow-only diagnostic/write restrictions under a reviewed test matrix; retain named identity, invite activation, tenant/role, owner-only controls and no bootstrap. Never simply loosen all consumers of `productionDesk()`. |
| Outlook read-only scheduler | **Current production limitation, addressed in held coexistence draft below:** `outlookDiscoveryBlockers()` and `previewShadowAllowed()` currently require public flags false, shadow email/SMS and verified mailbox/tenant/client. Changing public flags or sending mode shuts off current scheduled Outlook and transition-feed work. Preserve scoped read-only polling independently from explicitly approved messaging and calendar writes. Test production-style gates without live provider mutation. |
| `HORSEHEAD_NATIVE_CABIN_CHECKOUT` | **Launch blocker for direct PMS-native paid booking:** `nativeCabinConfig()` only accepts a preview/disposable sandbox; no production-native charge path. Existing Airbnb direct links are retained. A separately verified production adapter, signed receipt/webhook ledger, tax/policy/rates approval, idempotency, concurrency, failed/expired payment recovery and approved channel authority are required before native direct checkout. Never switch sandbox settings to live or fake a payment. |
| `HORSEHEAD_VERIFIED_EVENT_DATES` | Keep off until signed event windows are authoritative. Public offers are inquiries, not holds or reservations. Tour windows must match Scott's calendar, capacity and staff dates. |
| `HORSEHEAD_SEND_MODE=shadow` and `HORSEHEAD_SMS_MODE=shadow` | Keep shadow till explicit approval, verified recipient routing, deliverability and consent. Branded templates and synthetic AI passed; don't promise delivery. New receipt confirmation must validate exact persisted request, not merely URL parameters. SMS requires Twilio account, sender/A2P and Scott's verified phone; actual replies route to Scott and pause automation until released. |
| `HORSEHEAD_TURNSTILE_MODE=live` (configured) | Four production variables stored for current Vercel host; true widget E2E on authorized public forms not yet exercised. Confirm expected hostname changes to approved www host only at approved cutover; no DNS change yet. |
| Finance and live posting | Production finance read-only scans/sandbox transport verified. Confirm signed invoice/milestone terms, QuickBooks write scope, webhooks and live Stripe settlement behavior in a separately approved controlled procedure. `HHL_ENABLE_INVOICE_POSTING` stays false until authorized. |

## Unresolved source review — keep protective blocks

Review the private exception handoff for signed agreement, customer identity and payment evidence. The separate internal record list includes package/charge discrepancies, amended date conflict, unpaid direct allocations, and unapplied source funds. No definitive source evidence supports guessing allocations. Keep the private customer references outside the public repository. Retain existing protected dates until Scott verifies each disposition.

## Approved transition ordering (planning only)

1. Jake/Scott review the private photo-first preview (or PDF). Approve wording/photography, current rates, signed contracts, legal/booking/arrival/cancellation terms, actual RSVP dependencies if still in use, and intended payment/channel authority. Confirm legacy media and redirects; keep old site available.
2. Resolve or explicitly retain the outstanding exceptions with protected blocks and written disposition. Verify last authoritative Hostaway and VenueX reservation/lead/tour/contact exports against the native ledger. Preserve source IDs, balances, audit history, and old accounts until migration verified. No speculative contact merges or payments.
3. Owner completes generic staff setup through signed-in `/operations/setup`; verify Scott and named Jake access plus generic staff role read/tour/local draft constraints. Review and test separate go-live-capable staff, calendar, and Outlook permissions while keeping all real messaging off. Gate live provider writes independently.
4. Configure Airbnb and Vrbo direct iCal mappings only with explicit approval: one true feed per unit, no duplicates. Test per-unit imports and PMS private reciprocal exports with controlled blocks, mapped UTC/Central dates and no guest data. Validate stale-feed refusal and failed/resumed poll behavior. Repoint six Find A Place feeds from Hostaway to PMS-owned exports during an approved handoff. Verify all channels acknowledge blocks before removing temporary sources.
5. Take a timestamped final snapshot of legacy reservations, holds, overlapping occupancy, active tours, lead state and financial balances immediately before transition. Keep existing systems usable until authoritative replacements agree. Fail closed when freshness/identity/availability cannot be verified. Do not retire the old channels just because a static export matches.
6. Approve new domain/SEO/canonical/redirect/analytics and Turnstile host config; deploy only an approved, fully tested release. Check public photo/navigation, actual form receipts and calendar protection, owner/staff desk, Outlook intake, finance and provider routes. Test communications with explicitly allowed recipient and separate sandbox or staff-only delivery. No live customer send by default.
7. Only once replacement direct calendar ingestion/export, payments and communications are proven and Jake/Scott authorize, plan VenueX automation disable and Hostaway transition. Never cancel contracts or disable a revenue source automatically.

## Rollback

If any new public form fails, calendar sync is stale, named staff cannot access their desk, a payment differs, or guest communications escape the gate: do not proceed to service discontinuation. Disable the specific new public/write/send feature first; leave verified source systems active. Return to the last known good Vercel deployment and prior DNS configuration only with approval and a recorded snapshot; do not change mail MX or alter source balances. Preserve any new genuine PMS reservations, signed receipts, audit rows and blocks; reconcile each before changing provider authority, and avoid booking the same dates twice. Record incident, rollback time, impacted integration, actual source state and retest. Do not delete live database rows or revert financial records wholesale.

This runbook does not authorize new production changes. It clarifies the remaining engineering and business dependencies rather than declaring full legacy replacement ready.

## Held public-shadow coexistence implementation

This draft proposes a new explicit opt-in, `HHL_PUBLIC_SHADOW_COEXISTENCE=true`. It is **not configured or activated** in production. It requires Vercel production/main, staff desk enabled, valid staff secret and database, bootstrap disabled, email **and** SMS shadow, explicit public flags, and site live before public forms. Public forms additionally require live-configured Turnstile, not off/test. Existing named activated sessions and local role checks remain; source changes, invoice provider check/post, SMS consent, SMS webhooks, customer job processing and Graph writes are disabled. Previously queued jobs are held, and this mode does not enqueue future guest delivery jobs. Outlook scheduler uses the existing verified mailbox/folder/calendar pins and saved start state only; pinned iCal imports continue. New pins and capture start are blocked. Owner can pause capture. No unverified calendar is accepted for tour availability. Local tour bookings must be monitored manually by staff; no external calendar projection/email/text is promised.

Deploy and verify only after Jake and Scott approve, with both delivery modes shadow; keep legacy authoritative until transfer evidence is complete. If opting in before public flags, verify staff and inbound scheduler again before enabling public forms; after public enablement, verify guest receipts and staff role boundaries. No queued message replay. A future separately approved live-messaging mode needs an explicit migration of job eligibility and provider calendar-write authority, not toggling the existing shadow flag. This mode does not make native cabin payments or direct OTA migration ready.

Never operate two independent public self-service tour booking writers against different calendars. During shadow coexistence, turn on public tour intake only after the authorized handoff of tour scheduling authority, with actual slot checks against the existing verified Outlook calendar and staff monitoring; the old service can remain available for historical review but must not independently accept a conflicting slot. If this cannot be arranged, keep self-service forms off until that approval. The pinned iCal refresh can still run if Outlook capture is paused or temporarily fails.

## Combined review package — HOLD, not a release

This integration branch combines the exact photo-first PR 14, receipt and coexistence PRs 15–16, and native sandbox recovery and review PRs 17–18. Existing main production remains unchanged. Do not merge the individual drafts as well as the combined package; choose an explicitly reviewed release scope and retest against then-current main. No production schema migration, configuration changes, customer delivery, or payment acceptance is included in this review.

| Function | Verified state / next action |
|---|---|
| Staff operations | Scott's named manager login and existing production desk verified; owner must activate limited generic staff login. Staff may schedule tours, read records/calendar and save local invoice drafts; provider posting stays separate. |
| Historical records and finances | Source invoices, payments and imported stays reconciled; unresolved date/payment exceptions and unapplied funds require signed evidence and protected dates, not guessed allocations. Hostaway is transitional only. |
| Outlook and lead intake | Scoped live read-only polling and linked captures verified; held public intake and receipts tested in isolation. Confirm tour authority before enabling forms. |
| Horsehead AI Concierge | Synthetic production model and draft-only historical provenance checks verified; staff identity is separate. Review live-data eligibility and approved facts at cutover; actual customer sending awaits explicit authorization. |
| Public website | Exact approved-for-review photo-first draft preserved; Jake/Scott review after New Year, then verify actual public forms and Turnstile hostname. No DNS change. |
| QuickBooks / Stripe | Actual read-side reconciliation and isolated bidirectional sandbox transport verified; no actual live posting or payment test. Controlled live authority/pilot still requires approval. |
| Cabin checkout | Held sandbox recovery, signed event handoff and read-only management exception queue; no enabled production rate plans or actual direct checkout. See [native checkout prerequisites](NATIVE-CABIN-SANDBOX-RECOVERY.md). |
| External calendar authority | Existing twelve transition feeds healthy at last check. Direct Airbnb/Vrbo connections await approval; FAP must switch to verified native exports before retiring temporary Hostaway sources. |
| Email / SMS | Branded renders and shadow-only controls verified; actual staff-only deliverability test and any automatic customer sends require approval. Twilio credentials, sender registration, consent and Scott's verified phone still required. |
| Cutover | No domain change, cancellation, or release until explicit approval, final authoritative snapshot, real entry-point checks and rollback plan. |

The production operator must recheck current source freshness, review outstanding protected exceptions and validate approval-dependent business terms immediately before any approved transition; a green test suite is not a substitute for those decisions.
