# Horsehead public form verification (prepared; OFF)
No Cloudflare credentials, DNS, public communications or booking flags were
changed. This is a separate deployment-readiness patch, not public launch.

## Connection checklist (when Jake and Scott approve public launch)
1. In Cloudflare Turnstile, create a **Managed** widget for the approved public
   website hostname. Use exactly the intended canonical hostname; arrange
   canonical redirects separately before public launch. Do not add localhost,
   preview or wildcard hostnames to the production widget. No DNS proxy required.
2. In the Horsehead PMS Vercel **Production** environment only, set:
   - `HORSEHEAD_TURNSTILE_MODE=live`
   - `HORSEHEAD_TURNSTILE_SITE_KEY` to the widget's public site key.
   - `HORSEHEAD_TURNSTILE_SECRET_KEY` to the widget's private secret. Store as
     sensitive; do not put it in chat, code, NEXT_PUBLIC variables, or logs.
   - `HORSEHEAD_TURNSTILE_HOSTNAME` to the exact approved hostname (no protocol/path).
   - Leave `HORSEHEAD_TURNSTILE_ISOLATED` unset (or false).
3. Deploy and test each action independently: event inquiry, tour booking,
   cabin quote, cabin checkout. The cabin checkout remains independently
   sandbox-only and existing public automation/communications switches remain
   unchanged. Do not turn them on for the sake of verification.
4. Ensure browser content restrictions permit
   `https://challenges.cloudflare.com` scripts/frames. If adding CSP, refer to
   Cloudflare's official CSP guidance before changing it.
   Confirm that missing, incorrect, reused, expired, wrong-host and wrong-action
   responses are rejected with no records/holds created. Confirm that staff,
   imported Outlook leads, background workers, signed webhooks and receipts
   are unaffected. Verify no automatic outbound messages or real charges.
5. If not ready, remove every Turnstile-related variable and leave mode absent
   or `off` (all related settings absent). A partial, misspelled, or mismatched
   configuration intentionally fails closed, rather than silently bypassing
   security. Existing independent public entry gates remain in effect.

## Test isolation
For fixture-only browser testing, use the official dummy site/secret pair
in a disposable Vercel Preview with
`HORSEHEAD_TURNSTILE_MODE=test`, `HORSEHEAD_TURNSTILE_ISOLATED=true`,
`HORSEHEAD_DISPOSABLE_TEST=true`, shadow email/SMS and both site and automation
live flags false. No real credentials, hostnames, guest data, or provider
charges. Dummy responses have synthetic hostname example.com, no action
and synthetic timestamps. They are accepted only in this isolated test
mode; mock tests exercise the stricter actual live response validation.
Do not use dummy keys on production. Existing public lead/tour gates are
not opened in this test mode; their guard ordering is fixture-tested,
and real end-to-end testing remains a launch approval item.

Verification checks Cloudflare Siteverify on the server; tokens expire
after five minutes and Siteverify prohibits reuse. Each cabin step
gets a fresh token; unsuccessful requests reset the widget. Provider
failure or timeout rejects. A token or success is never stored, cached
or logged by this integration. No visitor IP is sent to Siteverify.

Official technical guidance:
- https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
- https://developers.cloudflare.com/turnstile/troubleshooting/testing/
