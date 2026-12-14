// Trusted, server-side domain helpers. No provider calls or database writes.
// Identity and grants must be loaded from verified staff records, never browser claims.
import { stayRange } from './domain.mjs';

const grants = Object.freeze({
  owner: ['calendar.read','calendar.write','reservations.read','reservations.write','customers.read','customers.write','messages.read','messages.send','tours.write','tasks.read','tasks.write','finance.read','finance.write','reports.read','content.write','knowledge.write','integrations.manage','staff.manage','audit.read'],
  technical: ['integrations.manage','audit.read'],
  staff: ['calendar.read','reservations.read','tasks.read'],
});
const known = new Set(grants.owner);
export function canAccess(staff, permission) {
  if (!staff || staff.active !== true || !Object.hasOwn(grants, staff.role) || !known.has(permission)) return false;
  const denied = Array.isArray(staff.denied) ? staff.denied : [];
  const additional = Array.isArray(staff.granted) ? staff.granted : [];
  return !denied.includes(permission) && (grants[staff.role].includes(permission) || additional.includes(permission));
}
const present = v => typeof v === 'string' && v.trim().length > 0;
const mappingKey = m => JSON.stringify([m.provider,m.accountId,m.listingId]);
const mappingValid = m => m && [m.provider,m.accountId,m.listingId,m.resourceId].every(present);

// An echo is not another guest reservation. External holds are only forwarded
// when their original source is verified and the destination explicitly allows it.
// Use stable local IDs for exports, and keep origin metadata on import.
// No date-only heuristic may automatically discard a genuine booking.
export function calendarExportDecision(block, destination) {
  if (!mappingValid(destination) || destination.enabled !== true) return {export:false,reason:'destination_disabled_or_invalid'};
  if (!block || !present(block.id) || block.resourceId !== destination.resourceId) return {export:false,reason:'resource_mismatch'};
  stayRange(block.start,block.end);
  if (block.state === 'released' || block.state === 'cancelled') return {export:false,reason:'inactive'};
  if (!['held','confirmed','external','maintenance'].includes(block.state)) return {export:false,reason:'unknown_state'};
  if (block.source === 'local') {
    if (!['held','confirmed','maintenance'].includes(block.state)) return {export:false,reason:'invalid_local_block'};
    return {export:true,reason:'local_block',uid:block.id+'@pms-calendar'};
  }
  if (block.source !== 'external' || block.originVerified !== true || !mappingValid(block.origin) ||
      block.origin.resourceId !== block.resourceId || !present(block.originEventId)) return {export:false,reason:'unknown_origin'};
  if (mappingKey(block.origin) === mappingKey(destination)) return {export:false,reason:'origin_echo'};
  if (destination.forwardExternal !== true) return {export:false,reason:'forwarding_not_approved'};
  return {export:true,reason:'verified_external_block',uid:block.id+'@pms-calendar'};
}

// Snapshot identity includes provider account and external ID; missing IDs are
// never treated as globally stable. Callers stage unmatched rows for manual review.
export function sourceIdentity(row) {
  if (!row || ![row.provider,row.accountId,row.externalId].every(present)) return null;
  return JSON.stringify([row.provider,row.accountId,row.externalId]);
}
export function classifyMigrationRow(row, knownRows) {
  const key = sourceIdentity(row);
  if (!key || !present(row.fingerprint)) return 'review';
  if (!Array.isArray(knownRows)) throw new Error('Migration index unavailable');
  const matches = knownRows.filter(x => sourceIdentity(x) === key);
  if (matches.length > 1) return 'review';
  if (!matches.length) return 'stage_new';
  return matches[0].fingerprint === row.fingerprint ? 'unchanged' : 'stage_update';
}

// Operational metrics, not an accounting ledger. Count confirmed reservations
// only once by internal ID. Use invoice/booking-level canonical financial totals;
// do not sum repeated webhook snapshots or imported availability blocks.
export function summarizeOperations(rows) {
  if (!Array.isArray(rows)) throw new Error('Reservation data unavailable');
  const seen = new Set(), moneySeen = new Set();
  const out = {confirmedCabins:0,confirmedWeddings:0,holds:0,externalBlocks:0,maintenance:0,review:0,
    verifiedContractCents:0,verifiedCollectedCents:0,verifiedOutstandingCents:0,verifiedCreditCents:0,unverifiedFinancialRecords:0};
  const add = (key, amount) => {const n=out[key]+amount;if(!Number.isSafeInteger(n))throw new Error('Financial total overflow');out[key]=n;};
  for (const row of rows) {
    if (!row || !present(row.id) || seen.has(row.id)) throw new Error('Missing or duplicate reservation ID');
    seen.add(row.id);
    if (row.state === 'review') {out.review++;continue;}
    if (['cancelled','expired','released','inquiry'].includes(row.state)) continue;
    if (row.kind === 'external') {out.externalBlocks++;continue;}
    if (row.kind === 'maintenance') {out.maintenance++;continue;}
    if (!['cabin','wedding'].includes(row.kind)) {out.review++;continue;}
    if (row.state === 'held') {out.holds++;continue;}
    if (row.state !== 'confirmed') {out.review++;continue;}
    out[row.kind==='cabin'?'confirmedCabins':'confirmedWeddings']++;
    const m=row.financial;
    if (!m || m.verified!==true || m.currency!=='USD' || m.disputed===true ||
        !present(m.canonicalKey) || ![m.totalCents,m.netCollectedCents].every(n=>Number.isSafeInteger(n)&&n>=0)) {
      out.unverifiedFinancialRecords++;continue;
    }
    if(moneySeen.has(m.canonicalKey)) throw new Error('Duplicate canonical financial reference');
    moneySeen.add(m.canonicalKey);
    add('verifiedContractCents',m.totalCents);
    add('verifiedCollectedCents',m.netCollectedCents);
    add('verifiedOutstandingCents',Math.max(0,m.totalCents-m.netCollectedCents));
    add('verifiedCreditCents',Math.max(0,m.netCollectedCents-m.totalCents));
  }
  return out;
}
