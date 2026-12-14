# Combined staging build (December 14, 2026)

The branch combines the existing VenueX automation and private PMS foundation. It is not a production release. Do not change Horsehead's GoDaddy DNS or existing Stripe, Hostaway, VenueX, Outlook or QuickBooks operations.

## Deployment contract

Use a verified, stable Vercel staging HTTPS origin; no assumed project alias. Set HORSEHEAD_PUBLIC_URL to that origin. Keep public live flags false, send mode shadow, SMS off, calendar writes off, and webhook intake disabled until the isolated database is ready. No real customer data in a public or unprotected preview. Do not include any real credentials in Git.

The existing public site continues serving its original links. The prior legacy deposit receipt endpoint returns 503 on the combined branch because it can write to a different calendar than the PMS engine. The two inventory models are not yet reconciled. Do not enable automatic booking or payment confirmation.

## Sandbox webhook endpoints (code present; not a working deployment)

- POST /api/webhooks/stripe
- POST /api/webhooks/quickbooks

The receiver verifies the signature against the exact bounded request bytes. Stripe accepts sandbox events only, requires the configured account ID and rejects mismatched Connect account events. Direct Stripe events may not contain an account field; before enabling any worker verify the account by canonical API retrieval using sandbox credentials. Intuit expects signed CloudEvents arrays and filters to the explicitly connected sandbox realm and relevant entities. Neither provider's notification proves a payment is settled. Both queue only identifiers in pms_private.webhook_inbox, deduplicated by provider, account and event ID. The response means accepted into the inbox, not confirmed as a booking. Storage failure returns 503, invalid signatures return 401. No worker exists to consume this queue yet.

Only enable HORSEHEAD_WEBHOOK_INGEST_MODE=sandbox after applying and testing the draft schema and inbox migration in a dedicated disposable database. Use distinct test credentials, a sandbox QuickBooks realm and a Stripe sandbox account. Do not reuse the live Stripe webhook destination. Verify the staging endpoint can receive provider-signed callbacks without weakening protection on private pages; use an intentional isolated receiver if Vercel deployment protection blocks callbacks.

## Next implementation gates

1. Resolve all CI failures, add a clean dependency lockfile, and run a full Next.js build and browser QA.
2. Reconcile the legacy venue window and PMS allocation models. Use one authoritative calendar for overnight rentals and event packages; preserve exact timed venue resources and setup/cleanup, shared cabin dependencies and tour capacity. Do not infer event bookings from historical CRM booked-date fields.
3. Convert reviewed draft schemas to tested migrations; provision a dedicated test environment, least-privilege server role and named staff authentication. Test RLS, session revocation and backup/restore. Do not run scripts against the live database without explicit cutover approval.
4. Implement checkout and provider canonical reads, secure QuickBooks OAuth state/realm binding and encrypted token storage, durable retries, idempotent payment reconciliation, and separate refund/dispute review. Do not automatically confirm from webhook data. Verify invoice-linked applied payments, contract, amount, currency, active hold, matching provider account and allocations inside a transaction.
5. Implement and review public application-specific privacy policy and terms and QuickBooks connect/reconnect/disconnect pages; OAuth callback is proposed as /api/quickbooks/callback. None of those URLs is ready to submit.
6. Reconcile authorized Hostaway reservation/block/balance exports, VenueX history and the authoritative event ledger. Test every active channel and Outlook in shadow.
7. Apply the approved production domain only at cutover, preserving mail DNS and existing services. Rotate exposed credentials and use environment-specific keys. Keep rollback available.

The required production endpoint host is not established until the Vercel project and actual deployment URL are verified. Do not enter guessed URLs in Intuit.
