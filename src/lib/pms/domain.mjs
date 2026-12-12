// Pure domain rules; inputs must originate from trusted server-side records.
// Do not expose paymentDecision as a public endpoint. Confirmation requires a locked database transaction.
function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

function stayRange(start, end) {
  if (!validDate(start) || !validDate(end) || start >= end) throw new Error("Invalid local date range");
  return {start,end};
}

function findConflicts(requested, existing) {
  if (!Array.isArray(requested) || requested.length === 0) throw new Error("At least one resource is required");
  if (!Array.isArray(existing)) throw new Error("Availability inventory unavailable");
  const active = new Set(["held","confirmed","external","maintenance"]);
  for (const block of [...requested,...existing]) {
    if (typeof block.resourceId !== "string" || !block.resourceId.trim()) throw new Error("Missing resource");
    stayRange(block.start,block.end);
  }
  return existing.filter(block => {
    if (!active.has(block.state) && !["released","cancelled"].includes(block.state)) throw new Error("Unknown inventory state");
    return active.has(block.state) && requested.some(req => req.resourceId === block.resourceId && req.start < block.end && block.start < req.end);
  });
}

function paymentDecision(reservation, snapshot, now) {
  if (!Number.isFinite(Date.parse(now))) throw new Error("Invalid clock");
  if (!reservation || !snapshot) return {action:"review",reason:"missing_record"};
  const provider=reservation.kind==="cabin"?"stripe":reservation.kind==="wedding"?"quickbooks":null;
  if (!provider || provider!==reservation.paymentProvider || provider!==snapshot.provider ||
      !reservation.providerAccountId || reservation.providerAccountId!==snapshot.providerAccountId ||
      !reservation.paymentReference || reservation.paymentReference!==snapshot.reference ||
      !(/^[A-Z]{3}$/).test(reservation.currency ?? "") || reservation.currency!==snapshot.currency || snapshot.verified!==true) {
    return {action:"review",reason:"payment_identity_mismatch"};
  }
  if (!Number.isSafeInteger(reservation.requiredCents) || reservation.requiredCents<=0 ||
      !Number.isSafeInteger(snapshot.netPaidCents) || snapshot.netPaidCents<0) {
    return {action:"review",reason:"invalid_amount"};
  }
  if (snapshot.disputed===true || snapshot.reversed===true) return {action:"review",reason:"payment_reversal"};
  if (reservation.state==="confirmed") {
    if (snapshot.netPaidCents < reservation.requiredCents) return {action:"review",reason:"confirmed_payment_shortfall"};
    return {action:"unchanged",reason:"already_confirmed"};
  }
  if (reservation.state!=="held") return {action:"review",reason:"not_held"};
  if (!reservation.holdExpiresAt || !Number.isFinite(Date.parse(reservation.holdExpiresAt)) ||
      Date.parse(reservation.holdExpiresAt)<=Date.parse(now)) return {action:"review",reason:"hold_expired"};
  if (snapshot.netPaidCents<reservation.requiredCents) return {action:"await_payment",reason:"below_threshold"};
  if (reservation.kind==="wedding" && typeof reservation.contractRequired !== "boolean") {
    return {action:"review",reason:"missing_contract_policy"};
  }
  const acceptedAt = Date.parse(reservation.contractAcceptedAt);
  if (reservation.contractRequired && (!Number.isFinite(acceptedAt) || acceptedAt > Date.parse(now))) {
    return {action:"await_contract",reason:"contract_required"};
  }
  return {action:"confirm_in_transaction",reason:"qualifying_payment"};
}
export { validDate, stayRange, findConflicts, paymentDecision };
