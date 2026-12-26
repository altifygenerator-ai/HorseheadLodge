// Signed inbox identifiers are a trigger, not payment evidence. Only canonical
// account-scoped test resources with both native tags can reach the sandbox ledger.
import {stripeRequest,verifyAccount,validRunId} from './sandbox-checkout.mjs';
const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'[A-Za-z0-9_]{1,160}$').test(v);
const sessionTypes=new Set(['checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed']);
const intentTypes=new Set(['payment_intent.succeeded','payment_intent.payment_failed']);
const disputeTypes=new Set(['charge.dispute.created','charge.dispute.closed']);
/** @returns {{outcome:'review'}} */
const semanticReview=()=>({outcome:'review'});
const exact=(v,key)=>v?.id===key&&v.livemode===false;
/** @returns {{outcome:'review'|'not_native'}|{outcome:'target',requestId:string,bookingId:string}} */
const tags=o=>{
 const requestId=o?.metadata?.horsehead_native_checkout,bookingId=o?.metadata?.horsehead_native_reservation;
 if(requestId==null&&bookingId==null)return {outcome:'not_native'};
 if(!validRunId(requestId)||!validRunId(bookingId))return semanticReview();
 return {outcome:'target',requestId,bookingId};
};
/** Every provider call is GET; unsupported, ambiguous or mismatched identities
 * cannot be used to confirm a reservation. No event payload or customer data retained.
 * @returns {Promise<{outcome:'review'|'not_native'}|{outcome:'target',requestId:string,bookingId:string,sessionId:string|null,paymentIntent:string|null}>} */
export async function nativeWebhookTarget(config,event,fetcher=fetch){
 if(event.account_id!==config.account)return semanticReview();
 const type=event.event_type,entity=event.entity_id;
 const get=path=>stripeRequest(config,path,'GET',fetcher);
 if(sessionTypes.has(type)){
  if(!id(entity,'cs_test_'))return semanticReview();
  await verifyAccount(config,fetcher);
  const s=await get('checkout/sessions/'+entity);
  if(!exact(s,entity))return semanticReview();
  const t=tags(s);return t.outcome==='target'?{...t,sessionId:entity,paymentIntent:null}:t;
 }
 if(!(intentTypes.has(type)||type==='charge.refunded'||disputeTypes.has(type)))return {outcome:'not_native'};
 await verifyAccount(config,fetcher);
 let pi=entity,chargeId=null;
 if(disputeTypes.has(type)){
  if(!id(entity,'dp_')&&!id(entity,'du_'))return semanticReview();
  const d=await get('disputes/'+entity);
  if(!exact(d,entity))return semanticReview();
  pi=d.payment_intent;
  if(!pi){if(!id(d.charge,'ch_'))return semanticReview();chargeId=d.charge;}
  else if(d.charge!=null){if(!id(d.charge,'ch_'))return semanticReview();chargeId=d.charge;}
 }else if(type==='charge.refunded'){if(!id(entity,'ch_'))return semanticReview();chargeId=entity;}
 if(chargeId){
  const ch=await get('charges/'+chargeId);
  if(!exact(ch,chargeId)||!id(ch.payment_intent,'pi_')||(disputeTypes.has(type)&&pi!=null&&pi!==ch.payment_intent))return semanticReview();
  pi=ch.payment_intent;
 }
 if(!id(pi,'pi_'))return semanticReview();
 const intent=await get('payment_intents/'+pi);
 if(!exact(intent,pi))return semanticReview();
 const t=tags(intent);
 return t.outcome==='target'?{...t,sessionId:null,paymentIntent:pi}:t;
}
