// Canonical reads only. No provider writes, confirmation or calendar mutations.
import {paymentDecision} from './domain.mjs';
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const stripeId=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'[A-Za-z0-9_]{1,160}$').test(v);
const cents=n=>{
 if(typeof n!=='number'||!Number.isFinite(n)||n<0)return null;
 const rounded=Math.round(n*100);
 return Number.isSafeInteger(rounded)&&Math.abs(n*100-rounded)<0.000001?rounded:null;
};
const review=(reference,reason)=>({reference,currency:null,netPaidCents:null,disputed:false,reversed:false,reason});
export function stripePaymentSnapshot(pi) {
 const reference=pi?.id;
 if(!stripeId(reference,'pi_')||pi.livemode!==false||!uint(pi.amount_received)||!uint(pi.amount)||pi.currency!=='usd')return review(null,'invalid_payment_intent');
 if(pi.status!=='succeeded')return pi.amount_received===0?{reference,currency:'USD',netPaidCents:0,disputed:false,reversed:false,reason:null}:review(reference,'unsettled_capture');
 const ch=pi.latest_charge;
 if(!ch||!stripeId(ch.id,'ch_')||ch.livemode!==false||ch.payment_intent!==reference||ch.currency!==pi.currency||
    ch.paid!==true||ch.captured!==true||ch.status!=='succeeded'||!uint(ch.amount_captured)||!uint(ch.amount_refunded)||
    ch.amount_captured!==pi.amount_received||ch.amount_captured!==pi.amount||ch.amount_refunded>ch.amount_captured||
    typeof ch.disputed!=='boolean')return review(reference,'charge_verification_required');
 return {reference,currency:'USD',netPaidCents:ch.amount_captured-ch.amount_refunded,disputed:ch.disputed,reversed:ch.amount_refunded>0,reason:null};
}
export function qboInvoiceSnapshot(invoice,payments) {
 const reference=invoice?.Id;
 if(typeof reference!=='string'||!/^\d{1,40}$/.test(reference))return review(null,'invalid_invoice');
 if(invoice.CurrencyRef?.value!=='USD'||!invoice.CustomerRef?.value)return review(reference,'invoice_identity_review');
 const total=cents(invoice.TotalAmt),balance=cents(invoice.Balance);
 if(total===null||balance===null||total<=0||balance>total)return review(reference,'invoice_amount_review');
 const links=invoice.LinkedTxn??[];
 if(!Array.isArray(links)||links.some(l=>l.TxnType!=='Payment'||!/^\d{1,40}$/.test(l.TxnId)))return review(reference,'credit_or_adjustment_review');
 const ids=links.map(l=>l.TxnId);
 if(new Set(ids).size!==ids.length||!Array.isArray(payments)||payments.length!==ids.length)return review(reference,'payment_links_incomplete');
 let paid=0;
 for(const id of ids){
  const matches=payments.filter(p=>p.Id===id);
  const p=matches[0];
  if(matches.length!==1||p.CustomerRef?.value!==invoice.CustomerRef.value||p.CurrencyRef?.value!=='USD'||!Array.isArray(p.Line))return review(reference,'payment_identity_review');
  const amount=cents(p.TotalAmt),unapplied=cents(p.UnappliedAmt??0);
  if(amount===null||unapplied===null||unapplied>amount)return review(reference,'payment_amount_review');
  let allocated=0,all=0;
  for(const line of p.Line){
   const value=cents(line.Amount),linked=line.LinkedTxn;
   if(value===null||!Array.isArray(linked)||linked.length!==1||linked[0].TxnType!=='Invoice'||!/^\d{1,40}$/.test(linked[0].TxnId))return review(reference,'ambiguous_credit_or_payment_line');
   all+=value;if(linked[0].TxnId===reference)allocated+=value;
  }
  if(all+unapplied!==amount||allocated===0)return review(reference,'payment_allocation_review');
  paid+=allocated;
 }
 if(!Number.isSafeInteger(paid)||paid!==total-balance)return review(reference,'balance_allocation_mismatch');
 return {reference,currency:'USD',netPaidCents:paid,disputed:false,reversed:false,reason:null};
}
export function compareShadowPayment(reservation,snapshot,identity,now) {
 if(snapshot.reason)return {outcome:'review',reason:snapshot.reason};
 if(!reservation)return {outcome:'not_linked',reason:'no_explicit_payment_reference'};
 const decision=paymentDecision(reservation,{provider:identity.provider,providerAccountId:identity.account,reference:snapshot.reference,
 currency:snapshot.currency,netPaidCents:snapshot.netPaidCents,verified:true,disputed:snapshot.disputed,reversed:snapshot.reversed},now);
 const outcomes={confirm_in_transaction:'would_confirm',await_payment:'await_payment',await_contract:'review',unchanged:'already_confirmed',review:'review'};
 return {outcome:outcomes[decision.action]??'review',reason:decision.reason};
}
export async function readStripeSnapshot(event,key,account,fetcher=fetch) {
 if(!/^(sk|rk)_test_/.test(key??'')||event.account_id!==account||!/^acct_[A-Za-z0-9]+$/.test(account??''))throw Error('sandbox_not_configured');
 const get=async path=>{
   const response=await fetcher('https://api.stripe.com/v1/'+path,{method:'GET',headers:{Authorization:'Bearer '+key,'Stripe-Version':'2022-11-15'},cache:'no-store',signal:AbortSignal.timeout(8000),redirect:'error'});
   if(!response.ok)throw Error('provider_read_failed');return response.json();
 };
 if((await get('account')).id!==account)throw Error('account_mismatch');
 let pi=event.entity_id;
 if(event.event_type.startsWith('checkout.session.')){
  if(!stripeId(pi,'cs_'))return review(null,'invalid_session_id');
  const session=await get('checkout/sessions/'+pi);
  if(session.id!==pi||session.livemode!==false)return review(null,'session_mismatch');
  pi=session.payment_intent;
 }else if(event.event_type.startsWith('charge.dispute.')){
  if(!stripeId(pi,'du_')&&!stripeId(pi,'dp_'))return review(null,'invalid_dispute_id');
  const dispute=await get('disputes/'+pi);
  if(dispute.id!==pi||dispute.livemode!==false)return review(null,'dispute_mismatch');
  pi=dispute.payment_intent;
  if(!pi&&stripeId(dispute.charge,'ch_')){const charge=await get('charges/'+dispute.charge);if(charge.id!==dispute.charge||charge.livemode!==false)return review(null,'charge_mismatch');pi=charge.payment_intent;}
 }else if(event.event_type.startsWith('charge.')){
  if(!stripeId(pi,'ch_'))return review(null,'invalid_charge_id');
  const charge=await get('charges/'+pi);
  if(charge.id!==pi||charge.livemode!==false)return review(null,'charge_mismatch');
  pi=charge.payment_intent;
 }
 if(!stripeId(pi,'pi_'))return review(null,'missing_payment_intent');
 const intent=await get('payment_intents/'+pi+'?expand%5B%5D=latest_charge');
 if(intent.id!==pi)return review(null,'payment_intent_mismatch');
 return stripePaymentSnapshot(intent);
}
