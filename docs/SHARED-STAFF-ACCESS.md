# Staff access model

Jake and Scott chose named owner/admin and manager logins, plus a limited shared operational staff login. The shared username is **staff@horseheadlakelodge.com**, used only as an internal PMS identifier; no mailbox or external account is created. A shared login cannot identify an individual worker in the audit trail. Named individual accounts remain preferable if audit accountability changes.

## Role boundaries

- **Owner (Jake):** staff access setup and revocation, integrations, owner diagnostics, native rate review, records and operational workflows.
- **Manager (Scott):** staff-facing calendar and inventory restrictions, venue holds, invoices and reviewed provider actions, guest-text handoff, tours and records. Existing owner-only diagnostics stay restricted.
- **Shared staff:** schedule and record tour outcomes; view calendar, lodging, wedding/guest records and existing invoice ledger; prepare local invoice drafts. No closure changes, holds, live provider reviews/posting, payments, inbox automation, broad business reports, staff management, or platform configuration.

Apply the reviewed staff migration and verify role tests before opening the shared login. Olivia's real-person identity and historical audit/correspondence remain unchanged; her former individual login is disabled and setup codes/sessions revoked. Do not recycle her email or name.

The migration prepares a disabled staff record with no password. From Jake’s existing owner account, visit `/operations/setup` and choose a strong password (14+ characters) or issue a private, one-time setup code. Use a password manager to share the credential securely; never email it or store it in this repository. Scott's existing named login/password is preserved.
