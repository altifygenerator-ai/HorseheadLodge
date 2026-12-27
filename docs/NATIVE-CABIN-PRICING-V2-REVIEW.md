# Native cabin pricing v2 — isolated review
This addendum is a candidate for the direct quote engine, **not** a live pricing
migration, approval workflow, booking API or rates import. Apply
`docs/sql/native-cabin-pricing-v2.sql` only to a disposable database, after the
existing PMS, native checkout, and owner review schemas. The existing public
and sandbox quote/checkout routes remain unchanged. No production prices are
configured or published; no provider, payment, reservation or communication
changes occur. The v2 tables and calculator are private, with no grant to
the runtime, anon, authenticated or service role.

## Review model
Each review covers one resource and one exclusive-end effective interval with
a confirmed uniform nightly rate. A stay must be fully within the interval,
within the existing 366-day forward booking window in America/Chicago, and
respect a confirmed minimum, maximum (up to 365) and guest capacity. A stay
spanning two periods must be reviewed rather than guessing a blended price.
The old owner-review and checkout APIs still have their previous limits;
they are not wired to this candidate.

Explicit configuration is required:
- Cleaning and capacity/stay limits.
- Extra-guest mode: none, per additional guest per night, or per additional
  guest per stay, with exact threshold and cents. Explicit zero/no fee is
  distinct from an unresolved rule.
- Length-of-stay discounts: none, or highest qualifying threshold *only*.
  Every tier has a minimum night threshold, integer basis points, and
  explicit basis: lodging only, lodging and extra guest, or the full pretax
  subtotal (including cleaning). No stacking. For the selected rule, round
  each eligible component discount half up to cents and subtract from that
  component. A configured tier above the confirmed maximum is rejected;
  conflicting source data must be resolved rather than silently ignored.
- Taxes: explicitly none, or named separate taxes, each with a rate in basis
  points and explicit taxable discounted components (lodging, extra guest,
  cleaning). Calculate every tax separately, round each half up to cents, then
  sum; no tax-on-tax. No estimated taxes, inherited channel markup or
  third-party platform fee defaults.
- Other fees must be explicitly confirmed absent; optional/pet fees and
  unsupported taxes are not implemented. Missing or unsupported configuration
  returns no calculation.
- The direct booking terms, source reference, owner approval reference and
  approval timestamp are required. Approvals are invalidated by changes to
  any parent field other than approval metadata and by any child tax or
  discount change. A separate explicit owner approval is required afterward.
  The isolated SQL fixture's approval records are synthetic test data.

The calculator returns gross and net lodging/extra/cleaning, selected tier,
separate discounts, taxable base and amount for every tax, subtotal and exact
total cents. It does not read or change a guest, calendar, active price plan
or checkout; even an approved review is not an availability quote.

## Tests
The normal database CI workflow installs the draft in its disposable
PostgreSQL service and runs `tests/native-cabin-pricing-v2.sql`, in a
transaction rolled back at the end. It checks:
- 2-night lodging and extra-person examples with 8 versus 10 guests, explicit
  per-stay versus per-night charge, minimum and capacity boundaries.
- 6/7/8/28/30-night tiers and nonstacking selection; 365 allowed, 366 rejected.
- Different discount bases, effective period end/overflow, separate tax
  bases, tax-on-discounted-amounts, exact cents and individually rounded taxes.
- The synthetic 8-night $148/cleaning $40/21% lodging-discount vector: net
  pretax $975.36, $19.51 and $82.91 tax lines, total $1,077.78. A combined
  10.5% rounding would be one cent lower.
- Missing or contradictory flags/tax tiers, unknown policy, unsupported fees,
  a future/missing approval, invalid input, and post-approval mutations fail
  closed. No native quote, checkout or app-role grant is added.

These are source-shaped **synthetic test vectors**, not confirmation of the
provider's discount basis, extra-person frequency, tax rounding or policy.

## Before wiring this into a guest quote
1. Complete and separately approve real direct terms: price coverage with dates,
   taxes and rounding, discount trigger/precedence/basis, extra-person
   frequency, pet/other fees, cancellation, payment timing and policies.
   Do not carry OTA cancellation rules/markups or a provider-specific fee into
   native direct checkout without explicit evidence and approval.
2. Add a dedicated owner-only review UI and transactionally authenticated
   approval path that locks/captures the immutable reviewed version. Import
   verified price periods as drafts, not as approvals. Keep legacy data
   readable; version the plan and retain complete source evidence. Explicitly
   reject unapproved, changed, or partially covered price intervals.
3. Extend existing quote, token, hold, payment ledger, Stripe test adapter and
   guest/staff receipt to bind and persist the full pricing snapshot (tax and
   discount lines, selected tier, guests, policy version, exact cents). Reprice
   under the same lock before holding dates; never recompute a historic
   accepted receipt. Update all date and stay validators for 365 nights.
4. Preserve all current independent, fresh calendar coverage, no-overlap,
   anti-abuse and Turnstile gates. Test quote-change races, reservation and
   idempotency/recovery/snapshot integrity, late payment, disputes and refunds
   in a disposable preview. Real payment, communications, provider/domain
   changes and service cancellation remain separately approval-gated.

No production schema deployment or activation is implied by this review.
