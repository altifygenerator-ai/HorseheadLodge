# Horsehead isolated staging deployment

The dedicated Horsehead Supabase project has been initialized with the tested private PMS and venue automation schemas, sandbox OAuth storage and shadow payment review storage. No live customers, reservations, transactions or staff accounts were imported. The runtime privilege role `horsehead_runtime` is NOLOGIN, NOSUPERUSER, NOBYPASSRLS, and receives DML privileges and scoped RLS policies only on application tables; API roles remain denied. Provision a separate login role inheriting this role and enter its database password directly in the protected deployment configuration. Do not use the database owner as the normal runtime identity.

The deployed Supabase changes were applied in migrations horsehead_private_pms_staging_foundation, horsehead_venue_automation_staging, horsehead_restrict_extension_and_shadow_oauth_storage, horsehead_private_runtime_role, and horsehead_shadow_payment_review. The extension btree_gist was moved to extensions. On a new project, reproduce the same server-only grants and policies before connecting the app; the review-only SQL files themselves are not sufficient for production.

## Deploy a stable Vercel preview

Use the existing project, verified Git repo altifygenerator-ai/HorseheadLodge and staging branch feature/horsehead-staging-integration, not main. Verify the deployment URL first. Keep deployment protection enabled for private management routes; plan explicit safe access for provider callbacks (no bypass secrets embedded in registered URLs). No GoDaddy DNS changes.

Set preview-only environment configuration. Values below are names or safe switches, not credentials.

- DATABASE_URL: dedicated runtime login using the appropriate TLS-enabled Supabase pooler connection.
- HORSEHEAD_PUBLIC_URL: actual HTTPS Vercel staging origin, no trailing slash.
- HORSEHEAD_STAFF_SECRET: independently generated strong random session signing secret.
- HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS=false; provision a named owner using the staff CLI with a protected password, never commit credentials.
- NEXT_PUBLIC_SITE_LIVE=false; NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE=false; HORSEHEAD_SEND_MODE=shadow; HORSEHEAD_SMS_MODE=shadow.
- HORSEHEAD_STRIPE_PROBE_MODE=sandbox for test key/account, shadow for a separately authorized read-only live key/account; no live charge API calls.
- STRIPE_SECRET_KEY: test key only; STRIPE_SANDBOX_ACCOUNT_ID: exact sandbox account; STRIPE_WEBHOOK_SECRET: development endpoint signing secret.
- STRIPE_SHADOW_READ_KEY and STRIPE_SHADOW_ACCOUNT_ID: separate, optional production read-only account probe, never used by sandbox webhook processing.
- HORSEHEAD_QBO_MODE=sandbox; QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET: rotated development credentials; QUICKBOOKS_SANDBOX_REALM_ID: explicitly selected sandbox company; QUICKBOOKS_TOKEN_ENCRYPTION_KEY: random 32-byte key encoded as 64 hex characters. QUICKBOOKS_WEBHOOK_VERIFIER: development verifier only.
- HORSEHEAD_WEBHOOK_INGEST_MODE=disabled until development endpoint credentials, the database and staging identity are verified. Then enable sandbox only.
- HORSEHEAD_LEGAL_PAGES_APPROVED=false until the owner reviews the proposed privacy/terms text, confirms actual provider/data handling, retention and requests procedures, and approves publication. These drafts are not a compliance approval.

After deploying, use /operations/integrations with a named owner account. Test authentication, then verify signed sandbox event intake and select Review next sandbox event. A shadow review reads provider records and stores derived results, never changes reservations, calendar allocations, invoices or payment records at the provider. QuickBooks payments recorded against an invoice are not necessarily settled funds; owner approval of confirmation policy remains mandatory. Unlinked events and adjustments are held for review. Initial Stripe sandbox checkout creation and live production payment reconciliation remain separate tasks.

OAuth redirect: /api/quickbooks/callback. Webhooks: /api/webhooks/stripe and /api/webhooks/quickbooks. Approved legal pages: /pms/privacy and /pms/terms. Management launch: /operations. Do not register unverified or unreachable URLs. Intuit production review, production callback, and disconnection/revocation workflow are not implemented.

Outlook remains disabled until mailbox-specific Exchange authorization and permission tests. No external booking-channel write is authorized. Do not change the existing Hostaway, VenueX, Stripe webhook, or Horsehead DNS configuration.
