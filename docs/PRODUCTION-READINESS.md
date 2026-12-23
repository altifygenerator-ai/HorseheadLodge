# Horsehead PMS readiness checklist

Snapshot: December 23, 2026. This checklist distinguishes verified production behavior from isolated preview tests and future activation. It is not an authorization to change customer communications, external calendars, payment settings or the main domain.

## Verified against production or source systems

- [x] Existing Horsehead repository and Vercel production staff desk recovered; original public site and DNS unchanged.
- [x] Scott's production manager sign-in and manager-only dashboard/calendar/history/financial views verified; owner diagnostics remain owner-only.
- [x] Olivia identified as a real employee, not the concierge. Her existing disabled/pending staff record and permissions were preserved. Cassie's account and exact intended permissions still need verification.
- [x] Outlook mailbox and calendar authentication restored; production scheduler completed at 15-minute intervals. Six missing leads captured for manual review, next run replay did not duplicate them. At 11:45 a.m. Central, latest successful poll and all 12 existing calendar feeds were current.
- [x] Historical Hostaway data and current reservation list compared. All 383 current source reservation IDs match a native record and archive; one additional expired historical record remains retained. Six newly discovered stays imported; three unpaid direct entries remain on manual review, with their existing blocks preserved. No unverified payments or guest balances changed.
- [x] QuickBooks: 768 imported invoice records compared with current connected company invoices. Existing historical payment/refund exceptions remain review items; 22 unapplied payments and five migration exceptions are not assumed to be resolved.
- [x] Stripe: 41 existing charges compared to the imported charge history; no live charge, refund, or balance modification was made.
- [x] Calendar: temporary read-only Hostaway imports and Find A Place feeds synchronized; native inventory guard checks supplemental blocks and stale feeds. Private PMS calendar export returns generic busy periods, not guest details. Hostaway tokens denied.
- [x] Airbnb and Vrbo each have eight unconfigured calendar source slots. No direct source URLs were added.

## Changes pending coordinated deployment and end-to-end proof

- [ ] Owner-only direct Airbnb/Vrbo import settings, provider URL validation, private reciprocal export and refresh. Leave URLs unset until the owner supplies/activates the real calendar connections.
- [ ] Horsehead AI Concierge: draft-only provenance and suppression safeguards, approved facts, manual verification of availability and dates; no automated customer delivery. Review production behavior after deployment.
- [ ] Manager-only local lodging pause, dated restrictions, temporary venue hold and linked cabin expiry; verify isolated fixture tests and production permissions without writing a real guest booking.
- [ ] Contact source linkage and native review queue: retain stable lineage, provisionally preserve distinct contacts unless identity evidence is corroborated, do not infer consent. Verify final transaction and counts.
- [x] Native cabin checkout: isolated Stripe-mocked HTTP flow, inventory hold, payment reconciliation, idempotency and guest receipt tested. Owner price review drafted; production checkout remains disabled.
- [ ] Confirm rate rules, taxes, cancellation terms, inventory activation and live payment approval separately.
- [x] Stripe and QuickBooks historical provider sandbox scan: refunds, disputes, payments, payouts and split QBO deposits reconciled; zero scan errors, two older signed notifications still missing.
- [ ] Wedding invoice drafting: link staff-reviewed payment milestones and agreement reference to exact event/native reservation; test no-provider local save. Live signed contract acceptance, invoice-to-native reservation confirmation and verified schedule policies remain separate. Do not use live test charges or alter current books.
- [ ] Verify branded email previews and human review path; real guest delivery remains disabled.
- [ ] Final staff workflow smoke tests, error/recovery checks and operational handoff.

## Cutover gates

- [ ] Resolve remaining source/financial exceptions or explicitly document their disposition; confirm any unverified staff permissions.
- [ ] Owner supplies direct Airbnb/Vrbo calendar URLs when ready; verify each unit, exports and a booking/block round trip before retiring Hostaway. Update the six Find A Place inbound feeds to their native PMS exports during approved cutover. Do not imply that an iCal feed is instant or prevents every external race.
- [ ] Confirm event/cabin public rate and tax rules, payment terms and actual channel authority; keep public live flags disabled until explicit launch.
- [ ] Verify that the PMS no longer requires Hostaway or VenueX after historical import and replacement external feeds.
- [ ] Explicit approval before changing main domain, canceling services, enabling live automated customer communications or SMS.

## Optional integrations after core readiness

- [ ] Prepare Twilio configuration, shadow tests, consented email/SMS lead workflow and immediate staff handoff on an inbound text. Guest replies must be recorded and routed to Scott; forwarding destination requires verification. Do not activate real sends.
- [ ] Prepare Cloudflare Turnstile server verification and public form protection with test keys; Jake will supply actual credentials. No DNS changes or live enforcement in this build stage.
