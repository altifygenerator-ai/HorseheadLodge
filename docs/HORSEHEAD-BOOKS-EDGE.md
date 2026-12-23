# QuickBooks integration Edge function

The existing deployed `horsehead-books` function v14 was recovered for version control, not replaced or deployed. The version in this repository uses the verified production staff desk origin by default, with an explicit HTTPS override and removes a duplicate-review rule that blocked any invoice belonging to the customer of one archived invoice number. Duplicate checks retain the draft ID, exact amount/date matches, full result-cap protection, staff review and the provider idempotency request ID. The separate original company identity verification remains unchanged.

The verified default staff desk is `https://horseheadlodge.vercel.app`. An optional `HHL_STAFF_DESK_ORIGIN` override must be a canonical HTTPS origin, only after approval of a domain change. Preserve existing production OAuth secrets and the current live posting flags. Do not turn on `HHL_ENABLE_INVOICE_POSTING` as part of deployment, create a live invoice to test, or send email.

Read-only provider checks and historical test evidence on Dec 23: finance scan successful, zero scan errors. Provider sandbox charge/refund, dispute, payment, payout and QuickBooks split payment readback matches; two older signed notifications remain absent in one $1 bridge run. Amount reconciliation alone is not proof of a live guest booking. Native contract, wedding booking and payment-installment linkage still require explicit evidence and staff review.

Use `node --test tests/horsehead-books-policy.test.mjs` to verify redirect and duplicate-review policy. Validate the recovered source in a disposable Edge test environment before any later production deployment.
