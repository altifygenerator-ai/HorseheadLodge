# Private PMS foundation — revised December 7, 2026

The existing public site, VenueX links, Hostaway bookings, and email services remain operational until reconciliation and owner-approved cutover. This branch is a first, non-live implementation. No marketplace or other PMS integrations are required beyond legacy migration.

## Domain model
- Separate cabin direct checkout (existing Scott Stripe account) and wedding inquiry/tour/custom QuickBooks invoice workflows.
- One inventory ledger for independently rentable cabins and explicit wedding resources. All overnight ranges are local property dates in America/Chicago, checkout exclusive. Include setup/cleanup as explicit resource allocations; confirm the venue-to-cabin dependencies with Scott before automation.
- No availability inferred from absent data. Fail closed for missing/stale authoritative feeds; maintain an inventory conflict queue. Use short holds and an atomic database exclusion constraint, not a client-side availability check. A late payment is reviewed rather than silently rebooking an expired hold.
- Payment webhook handlers must authenticate provider, account and event; retrieve canonical payment state; deduplicate events; lock reservation and payment reference, recheck allocation rows and hold expiry, then confirm allocations and reservation in the same transaction. Never assume invoice paid because an email or event says so. Refunds, chargebacks and unmatched invoices go to review. Do not release dates automatically from refunds.
- Wedding deposit threshold and contract requirement are owner-approved settings, not guessed. Attach invoice IDs to reservations; no name-based matching. QuickBooks Online vs Desktop remains open.
- The draft SQL in docs is not a migration and has not been run. Validate with a dedicated PostgreSQL/Supabase test environment, role/RLS tests, concurrency tests, rollback and schema advisors before generating a production migration.

## Channel connections
Airbnb, Vrbo, Booking.com, Marriott if active, Find A Place, and any other verified channels. Hostaway is temporary migration source only. Preserve original external listing IDs, bookings, modifications, manual blocks, and pricing/rules. iCal is an interim path where supported, not a real-time guarantee; verify both directions, dedupe imported UID/source and avoid echo loops. Full rate/availability/reservation channel API connectivity is subject to eligibility, certification and fees. Do not disconnect Hostaway until the new platform reconciles all future reservations, holds, and channel availability.

## Email and existing data
Preserve original mail hosting and DNS MX, SPF, DKIM and DMARC. Do not change domains or create mail forwarding rules until owner approval. Retain Scott's existing mailbox and Stripe association; retain contact and info routing if present; create Cassie only through the existing provider with authorization. Read-only authorized historical sync first, preserve provider and thread IDs, Sent mail, attachments and timestamps, with cursor checkpoints and duplicate prevention. Do not delete old emails, copy personal mail indiscriminately, or send automated replies while VenueX is active. Provider credentials and OAuth tokens belong in encrypted server-only storage, not source files or logs. Existing concierge remains draft-first.

## Build order / gates
1. This branch: domain rules, regression tests, initial inventory manifest, private data model draft.
2. Dedicated database, migrations, authenticated owner/staff roles, role-scoped dashboard, calendar CRUD, atomic holds/confirmation and audit trail. No public admin endpoints until authorization is implemented.
3. Direct cabin rates, taxes, checkout, Stripe test payments and idempotent webhooks.
4. Wedding CRM, tours, customized invoice association, QuickBooks test reconciliation and contract policy.
5. Hostaway read-only export and reconciliation; OTA connectivity and Find A Place; conflict and sync alerts.
6. Authorized mailbox and calendar sync, history import, staged concierge, automated emails, reporting, housekeeping, website management.
7. Acceptance tests: reservation counts and dates matched, no overlaps, external blocks and cancellations, payment replay and failures, timezone/DST, permissions, email continuity, channel pricing and availability. Scott approves cutover. Document rollback and retain read-only archives.

Outstanding: dedicated project and connection, Stripe authorization tomorrow, QuickBooks edition and authorization, Hostaway API/export, exact rates and pet fees, other unit rules, resource dependencies, wedding deposit/contract policy, mail provider and access, historical VenueX exports, channel manager approval. None of these are represented as working integrations.
