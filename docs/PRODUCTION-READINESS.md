# Horsehead PMS readiness checklist

Snapshot: December 23, 2026, 7:19 p.m. Central. This checklist distinguishes verified production behavior from isolated preview tests and future activation. It is not an authorization to change customer communications, external calendars, payment settings or the main domain.

## Verified against production or source systems

- [x] Existing Horsehead repository and Vercel production staff desk recovered; original public site and DNS unchanged.
- [x] Scott's production manager sign-in and manager-only dashboard/calendar/history/financial views verified; owner diagnostics remain owner-only.
- [x] Olivia identified as a real employee, not the concierge. Existing historical staff identity/correspondence is preserved. Jake and Scott later chose a separate limited shared staff login and retirement of Olivia’s individual login; keep named owner and manager logins intact.
- [x] Outlook mailbox and calendar authentication restored; production scheduler completed at 15-minute intervals. Six missing leads captured for manual review, next run replay did not duplicate them. At 11:45 a.m. Central, latest successful poll and all 12 existing calendar feeds were current.
- [x] Historical Hostaway data and current reservation list compared. All 383 current source reservation IDs match a native record and archive; one additional expired historical record remains retained. Six newly discovered stays imported; three unpaid direct entries remain on manual review, with their existing blocks preserved. No unverified payments or guest balances changed.
- [x] QuickBooks: 768 imported invoice records compared with current connected company invoices. Existing historical payment/refund exceptions remain review items; 22 unapplied payments and five migration exceptions are not assumed to be resolved.
- [x] Stripe: 41 existing charges compared to the imported charge history; no live charge, refund, or balance modification was made.
- [x] Calendar: temporary read-only Hostaway imports and Find A Place feeds synchronized; native inventory guard checks supplemental blocks and stale feeds. Private PMS calendar export returns generic busy periods, not guest details. Hostaway tokens denied.
- [x] Airbnb and Vrbo each have eight unconfigured calendar source slots. No direct source URLs were added.

## Core verification and post-launch prerequisites

Core staff release deployed Dec 23 at approximately 1:46 p.m. Central; all six hosted CI suites passed. Scott’s actual manager login, calendar, cabin restriction controls, venue hold and invoice draft screens verified; existing customer-facing systems remained disabled.

- [x] Owner-only direct Airbnb/Vrbo import settings, provider URL validation, private reciprocal export and refresh. Leave URLs unset until the owner supplies/activates the real calendar connections.
- [x] Horsehead AI Concierge: draft-only provenance and suppression safeguards, approved facts, manual verification of availability and dates; no automated customer delivery. Review production behavior after deployment.
- [x] Manager-only local lodging pause, dated restrictions, venue holds and linked cabin expiry tested in browser and verified on Scott’s production desk without writing a real guest booking.
- [x] Contact source linkage deployed and verified: 2,617 distinct provisional source profiles; all 384 retained Hostaway reservation customer links, 2,233 historical inquiries, 18 Outlook review captures, 24 historical tour records. Zero speculative merges; no automated delivery enabled.
- [x] Native cabin checkout: isolated Stripe-mocked HTTP flow, inventory hold, payment reconciliation, idempotency and guest receipt tested. Owner price review drafted; production checkout remains disabled.
- [ ] Confirm rate rules, taxes, cancellation terms, inventory activation and live payment approval separately.
- [x] Stripe and QuickBooks historical provider sandbox scan: refunds, disputes, payments, payouts and split QBO deposits reconciled; zero scan errors, two older signed notifications still missing.
- [x] Wedding invoice drafting links staff-reviewed payment milestones and agreement references to exact event/native reservation; browser tested local-only save, approved account view verified in production. Live signed contract acceptance, invoice-to-native reservation confirmation and verified schedule policies remain separate. Do not use live test charges or alter current books.
- [x] All branded HTML and plain-text email templates rendered in the exact deployed source; 23 Outlook/concierge tests passed, including template escaping, guest/staff separation, historical inquiry review, stop rules and write-gate checks. No actual email sent; live guest delivery remains disabled.
- [x] Scott’s production desk rechecked after the post-core release: actual named session, tour schedule/booking controls, local-only invoice drafting, guest text handoff inbox. Manager cannot issue staff activation codes. No actual tour, invoice, or guest message submitted. General staff activation/permissions passed the isolated browser fixture; production shared account remains disabled until the owner selects a password.
- [x] Finance Edge `horsehead-books` corrected version 15 deployed with existing authentication configuration; 7:10 p.m. Central read-only finance scan verified successful. No live provider writes.
- [ ] Owner activates the general staff credential and verifies its restricted production workflow; Scott signs off on the staff handover.

## Cutover gates

- [ ] Resolve remaining source/financial exceptions or explicitly document their disposition; confirm any unverified staff permissions.
- [ ] Owner supplies direct Airbnb/Vrbo calendar URLs when ready; verify each unit, exports and a booking/block round trip before retiring Hostaway. Update the six Find A Place inbound feeds to their native PMS exports during approved cutover. Do not imply that an iCal feed is instant or prevents every external race.
- [ ] Confirm event/cabin public rate and tax rules, payment terms and actual channel authority; keep public live flags disabled until explicit launch.
- [ ] Verify that the PMS no longer requires Hostaway or VenueX after historical import and replacement external feeds.
- [ ] Explicit approval before changing main domain, canceling services, enabling live automated customer communications or SMS.

## Optional integrations after core readiness (prepared, not activated)

- [x] Twilio shadow integration and durable guest-text handoff prepared, tested and deployed. Scott’s actual production inbox shows zero messages/alerts, no configured forwarding destination, and no automated reply. A guest response will pause both automated channels when eventually enabled. Provider verification, verified phone/consent, A2P requirements and credentials remain activation gates.
- [x] Cloudflare Turnstile server verification and public form safeguards tested and deployed disabled-by-default. Jake will supply real credentials before explicit enforcement. No DNS changes or live enforcement.

- [x] Separate limited shared staff account prepared in production (disabled, password pending). Tested role can schedule tours, read guest/reservation/invoice/calendar records and prepare local invoice drafts; no live invoice posting, financial provider controls, integration settings, or inventory holds. Olivia’s individual login remains disabled and her historical identity retained. Jake and Scott retain named accounts.
- [ ] Owner generates the one-time setup code at `/operations/setup` and chooses a strong initial staff password. Do not seed or transmit a password through this repository.

## Staff handover versus full platform cutover

The staff desk is deployed with existing data and shadow integrations. The legacy services are still required for active external listing/calendar transitions until verified direct connections and final source reconciliation. Leave all public booking, communications, SMS, and customer-facing launch modes off until owner approval of policy, pricing/taxes, live providers, signed contract terms, direct calendar mappings and final availability checks. The five known date/payment conflicts and other migration exceptions remain protected review items, not satisfied by deployment. Do not cancel Hostaway or VenueX based on this checklist alone.
