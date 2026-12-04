# Horsehead operations and concierge

The rebuild now includes the website inquiry form, event availability and tour scheduler, an authenticated operations page, and a Postgres-backed background worker. The existing public destinations remain the default until the cutover flag is enabled. The worker defaults to shadow mode, which stores prepared replies for review and leaves Outlook calendar records alone.

## Workflow

- One normalized email identifies a lead. Each inquiry retains its own source and message ID. Appointment records separately identify whether a guest, the agent, or staff booked the tour.
- The Outlook inquiry folder is polled by the worker. Approved marketplace sender addresses are configured per source. A marketplace message needs a recipient in its Reply-To header that differs from the platform sender. Ambiguous marketplace inquiries go to staff. Validate real examples for each provider before changing mail routing.
- The model can classify intent and interpret an explicit date. Email content comes from approved, versioned venue answers, live inventory, and fixed transactional replies. An owner can update each approved answer from the dashboard. A message cannot change calendar settings or venue policies.
- The agent can offer times by email. A guest's explicit signed BOOK reply books the offered slot if it is still open. The agent, guest and staff use the same availability check. Outlook blocks are considered and scheduled tours are projected to the selected calendar once live.
- The worker sends confirmations and reminders. A guest can reply to confirm or cancel. Staff only record outcomes the system cannot observe, such as attendance. Canceled and past unresolved appointments remain distinguishable in reporting.
- An event hold removes overlapping listings that share resources. A held listing automatically reappears at expiry if it is set to publish and its resources are still free. Event pricing displayed on the website and quoted for a specific date both come from the active inventory.
- An authenticated, agreed deposit receipt records the payment, confirms the reservation and queues the guest email. A deposit is accepted only for the linked eligible window and for its approved USD amount. The system does not create charges or sign contracts.
- Recurring follow-ups run at days 1, 4, 11, 18, 25, 32 and 39 by default; the first follow-up uses SMS when a linked phone explicitly opts in. The cadence is configurable. A reply, opt-out, booked tour or closed lead prevents older follow-ups. Staff handoffs and unrecoverable delivery failures are visible in Operations.

## Connect a staging environment

1. Set `DATABASE_URL` and run `npm run venue:migrate` against the intended PostgreSQL database. Use a separate database for staging. Create random staff, offer, receipt and cron secrets with at least 32 characters.
2. Sign in at `/operations`. Add Scott's current event holds and bookings before publishing open inventory. Enter approved deposit amounts, event package windows, room/cabin overlaps, tour availability and answers. The initial answers use Horsehead’s public website for prices and capacity. The Monday, Thursday and Sunday tour windows are from the VenueX settings observed in the audit. Staff can edit the hours and publish corrections in Operations.
3. Configure a Microsoft Graph app for the intended venue mailbox and calendar. Limit its mailbox access to the intended mailbox using the organization's Exchange application access controls. The integration uses mail read/write and send capabilities plus calendar read/write. Use a dedicated intake folder with rules for the approved inquiry channels and their replies. Start with `HORSEHEAD_SEND_MODE=shadow`, a test folder and a fresh `HORSEHEAD_INBOX_START_AT`.
4. Schedule the host to send `GET /api/venue/run` with `Authorization: Bearer <CRON_SECRET>` once per minute. Use the host's scheduler or an independent HTTP scheduler. The worker stores jobs and checks provider delivery state before retrying sends. Connect only one primary scheduler for the intended environment.
5. Confirm the public inquiry, direct tour, email offer and signed deposit flows in staging with a test mailbox and database. Verify attendee notifications, staff handoff routing and booking collision handling. Run a few provider-specific marketplace messages through shadow mode and compare the drafts with Scott's usual responses.
6. Route production inquiries and deployment URLs only after that check. Set `HORSEHEAD_PUBLIC_URL` to the configured public origin. Enable `HORSEHEAD_SEND_MODE=live` for the mailbox only when the existing responder is disabled for that mailbox flow. Build with `NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE=true` to switch the website links. Existing VenueX links continue to work when the feature flag is off.

## Reconcile the venue calendar

`knowledge/published-event-dates.json` preserves the 247 date windows and rates displayed by Horsehead’s availability page on November 30, 2026. Each row is a published stay window, and the VenueX snapshot uses individual dates. A tag disagreement on one day can also result from overlapping published packages. Operations keeps the dated snapshot available as a reference. Exact date-specific rates and available resources in the active system come from the reconciled calendar.

Generate the review template with `npm run --silent venue:import -- --template > reviewed-availability.json`. Supply Scott’s confirmed start and end times, venue rooms/cabins and deposit information. Set `include` only for reviewed windows. Add booked/held intervals using the same structure. Use `booked` with `listed: false` for calendar blocks with no associated customer, and add `holdEndDate` and `holdEndTime` for a hold. Resource IDs are defined in the initial migration. The template does not contain customer data and the filled file belongs in the private booking environment.

Run `npm run venue:import -- --check reviewed-availability.json` to validate against staging or production inventory via rollback. Run `npm run venue:import -- --apply reviewed-availability.json` to apply once verified. Overlapping booked/held resources, colliding reserved tour times, and exact duplicate open offers are rejected. Import keys prevent replay and existing rows are managed through Operations.

### Booking provider receipt

Connect the payment or booking provider through a trusted adapter that verifies the provider's payment and agreement first. Submit the following event to `POST /api/venue/receipt`:

```json
{
  "kind": "deposit_paid",
  "currency": "USD",
  "eventId": "payment-provider-event-id",
  "providerReference": "verified-deposit-reference",
  "windowId": "approved-horsehead-window-uuid",
  "amountCents": 250000,
  "email": "guest@example.com"
}
```

Set `X-Horsehead-Timestamp` to the current Unix seconds and `X-Horsehead-Signature` to base64url HMAC-SHA256 over the timestamp, a period, and the exact request body, keyed by `HORSEHEAD_RECEIPT_SECRET`. Keep this secret server-side. Duplicate events and payment references return a successful duplicate status. A conflict returns HTTP 409 and should be surfaced by the adapter for reconciliation. Derive the window ID and amount from the approved booking record, with the provider's confirmed payment data used to verify amount and currency.

The operations dashboard shows results for activity recorded in this system. Historical events and outcomes need a verified migration. The current code also includes consent-gated SMS, additional verified email source adapters, named staff accounts and archival lead/tour import. SMS is disabled until independent provider setup and authorization; website chat remains optional. See [integration parity](INTEGRATION-PARITY.md).
