# Native cabin checkout — draft, sandbox only

This adds the independent guest-to-ledger flow at `/book-cabin`, which returns
404 by default, including in Vercel Production. No existing website booking
links, vendors, DNS, payment setup, or automation are changed. The checkout
button explicitly identifies a sandbox, not a real booking. The application
cannot charge on a live Stripe account.

The new migration `docs/sql/native-cabin-checkout.sql` is review-only and
must be applied after `native-inventory-guard.sql` in a disposable test
database. No rates are seeded; a missing or ambiguous owner-approved nightly
price, fee, tax treatment, policy, dates/guest limits or required independent
calendar feed makes the cabin unavailable. No Hostaway feed can satisfy the
required direct provider list. Approval records and rate changes are
owner-controlled and not writable by the runtime. The initial workflow
supports one owner-approved flat nightly rate per continuous date range,
explicit cleaning/tax treatment, no pet surcharge or other optional addons,
one cabin, and full payment at checkout. Rates spanning two plans require
owner review rather than an invented blended price.

Required isolated preview test flags: existing sandbox checkout and shadow
flags plus `HORSEHEAD_NATIVE_CABIN_CHECKOUT=sandbox`,
`HORSEHEAD_NATIVE_CHECKOUT_ISOLATED=true`, `HORSEHEAD_DISPOSABLE_TEST=true`, and an independent randomly
generated 64-hex-character `HORSEHEAD_NATIVE_BOOKING_SIGNING_KEY`.
Use the separate disposable database and Stripe test account only. Do not
configure these on current live/staging shared data. The current booking
routes and credentials continue unchanged.

Quote is server priced, expires in five minutes, and binds the exact
approved terms, amount, resource and dates. Checkout revalidates the rate
and dates within the existing inventory lock; overlapping same-cabin requests
reject; exact request replay cannot create a second reservation. Each checkout
has a canonical customer FK; exact triple match among prior native contacts
can reuse the identity, but unverified imported or ambiguous records require
human review. Policies accepted and amount snapshots are audited. The guest
receipt requires a signed, Secure, HttpOnly cookie scoped to the site (24
hours), exposes only this booking's non-PII details and does not accept
client-submitted payment amounts or references. Payment is independently
re-fetched from the canonical Stripe account/session/intent/charge and only
then invokes existing atomic allocation confirmation. A late, conflicted,
refunded, disputed or mismatched payment requires staff review, never
calendar release or silent rebooking. Polling evidence is recorded with a
clearly synthetic canonical-checkout event ID, never represented as a signed
webhook. A bounded authenticated POST worker `/api/native-cabin/run` supports
reconciliation even if a guest closes the return page; no scheduler is
enabled in this draft.

Before live checkout can be approved: actual direct channel readiness,
owner-approved rates/taxes/policies and guest terms, dedicated live Stripe
account credentials/explicit live adapter and webhook reconciliation,
live checkout/chargeback/refund review, durable worker scheduling and guest
recovery access (verified-email delivery/account management), abuse protection,
staff visibility and operational acceptance. Do not activate customer email,
public checkout, or discontinue existing services until explicitly approved.

## Owner review

The separate `native-cabin-owner-rates.sql` migration and owner-only
`/operations/rates` screen allow Scott or an enabled owner to record
draft price periods and verified terms (including tax and cleaning).
Extra-guest, pet, seasonal and discount rules are captured as notes,
not applied to checkout. This review register never enables a cabin,
publishes a rate or inserts an active rate plan. No draft imports are
seeded, and neither migration is authorized for production by this PR.

For a disposable, additive candidate for structured direct pricing (long
stays, explicit extra-guest and discount rules, separate tax lines), see
[Native cabin pricing v2 review](NATIVE-CABIN-PRICING-V2-REVIEW.md).
It is intentionally not yet wired into the quote, hold, payment or receipt.
