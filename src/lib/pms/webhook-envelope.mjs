import {Buffer} from 'node:buffer';
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';

// Verification is intentionally independent of payment decisions.
// Notifications are untrusted as evidence of a settled payment, even when signed.
const stripeTypes = new Set([
  'checkout.session.completed','checkout.session.expired',
  'checkout.session.async_payment_succeeded','checkout.session.async_payment_failed',
  'payment_intent.succeeded','payment_intent.payment_failed',
  'charge.refunded','charge.dispute.created','charge.dispute.closed',
]);
const qboEntities = new Set(['creditmemo','customer','estimate','invoice','payment','refundreceipt','salesreceipt']);
const id = v => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,160}$/.test(v);
const eq = (a,b) => a.length===b.length && timingSafeEqual(a,b);
export class WebhookError extends Error {
  constructor(status) { super('Webhook rejected'); this.status=status; }
}
const reject = status => { throw new WebhookError(status); };
const parse = raw => { try { return JSON.parse(raw.toString('utf8')); } catch { return reject(400); } };

/** @param {Buffer} raw @param {string} signature @param {string} secret @param {string} account @param {number} [now] */
export function stripeSandboxEnvelope(raw,signature,secret,account,now=Date.now()) {
  if (!secret.startsWith('whsec_') || !/^acct_[A-Za-z0-9]+$/.test(account)) reject(503);
  const fields = signature.split(',').map(s=>s.trim().split('='));
  const times = fields.filter(x=>x[0]==='t').map(x=>x[1]);
  const time = times[0];
  if (times.length!==1 || !/^\d{1,12}$/.test(time??'') || Math.abs(Math.floor(now/1000)-Number(time))>300) reject(401);
  const expected = createHmac('sha256',secret).update(time+'.').update(raw).digest();
  if (!fields.some(([k,v])=>k==='v1' && /^[a-fA-F0-9]{64}$/.test(v??'') && eq(Buffer.from(v,'hex'),expected))) reject(401);
  const e = parse(raw);
  if (!e || e.object!=='event' || !id(e.id) || !e.id.startsWith('evt_') || typeof e.type!=='string') reject(400);
  if (e.livemode!==false || (e.account!=null && e.account!==account)) reject(403);
  if (!stripeTypes.has(e.type)) return [];
  const obj=e.data?.object;
  if (!obj || !id(obj.id)) reject(400);
  return [{provider:'stripe',account,eventId:e.id,eventType:e.type,entityId:obj.id}];
}

// Older Intuit subscriptions send grouped changes without a notification ID.
// Use immutable change fields so a regrouped retry has the same inbox key.
function legacyChanges(groups,realm) {
  const changes=[];
  if (!Array.isArray(groups) || groups.length>2000) reject(400);
  let count=0;
  for(const group of groups) {
    if(typeof group?.realmId!=='string') reject(400);
    if(group.realmId!==realm) continue;
    const entities=group.dataChangeEvent?.entities;
    if(!Array.isArray(entities) || (count+=entities.length)>2000) reject(400);
    for (const e of entities) {
      if(typeof e?.name!=='string') reject(400);
      const name=e.name.toLowerCase();
      if(!qboEntities.has(name)) continue;
      if(!id(e.id) || typeof e.operation!=='string' || !/^[a-z]{1,32}$/i.test(e.operation)
        || typeof e.lastUpdated!=='string' || e.lastUpdated.length>64 || !Number.isFinite(Date.parse(e.lastUpdated))) reject(400);
      const operation=e.operation.toLowerCase();
      const key=JSON.stringify([realm,name,e.id,operation,e.lastUpdated]);
      changes.push({provider:'quickbooks',account:realm,eventId:'legacy_'+createHash('sha256').update(key).digest('hex'),
        eventType:'qbo.'+name+'.'+operation+'.v1',entityId:e.id});
    }
  }
  return changes;
}

/** @param {Buffer} raw @param {string} signature @param {string} secret @param {string} realm */
export function quickbooksSandboxEnvelope(raw,signature,secret,realm) {
  if (!secret || !/^\d{1,40}$/.test(realm)) reject(503);
  const expected = createHmac('sha256',secret).update(raw).digest();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(signature) || !eq(Buffer.from(signature,'base64'),expected)) reject(401);
  const events = parse(raw);
  if (events?.eventNotifications!==undefined) return legacyChanges(events.eventNotifications,realm);
  if (!Array.isArray(events) || events.length>2000) reject(400);
  const result=[];
  for (const e of events) {
    if (!e || e.specversion!=='1.0' || !id(e.id) || typeof e.type!=='string' || typeof e.intuitaccountid!=='string') reject(400);
    if (e.intuitaccountid!==realm) continue;
    const m=/^qbo\.([a-z]+)\.([a-z]+)\.v1$/.exec(e.type.toLowerCase());
    if (!m || !qboEntities.has(m[1])) continue;
    if (!id(e.intuitentityid)) reject(400);
    result.push({provider:'quickbooks',account:realm,eventId:e.id,eventType:e.type,entityId:e.intuitentityid});
  }
  return result;
}
