import {database} from '@/lib/venue/db';
import {qboSandboxRead} from './qbo-sandbox';
import {readStripeSnapshot,qboInvoiceSnapshot,compareShadowPayment} from './shadow-payment.mjs';

type Inbox={provider:'stripe'|'quickbooks';account_id:string;event_id:string;event_type:string;entity_id:string};
type Snapshot={reference:string|null;currency:string|null;netPaidCents:number|null;disputed:boolean;reversed:boolean;reason:string|null};
const review=(reason:string):Snapshot=>({reference:null,currency:null,netPaidCents:null,disputed:false,reversed:false,reason});
async function readQuickBooks(event:Inbox):Promise<Snapshot>{
 const type=event.event_type.toLowerCase().split('.')[1];
 if(type!=='invoice'&&type!=='payment')return review('adjustment_or_non_invoice_event');
 let invoiceId=event.entity_id;
 if(type==='payment'){
   const {Payment}=await qboSandboxRead('payment',event.entity_id,event.account_id);
   if(Payment?.Id!==event.entity_id||!Array.isArray(Payment.Line))return review('payment_identity_review');
   const links=Payment.Line.flatMap((l:{LinkedTxn?:{TxnType:string;TxnId:string}[]})=>l.LinkedTxn??[]);
   if(links.some((l:{TxnType:string})=>l.TxnType!=='Invoice'))return review('credit_or_adjustment_review');
   const ids=[...new Set<string>(links.map((l:{TxnId:string})=>l.TxnId))];
   if(ids.length!==1)return review('multiple_or_missing_invoice_links');
   invoiceId=ids[0];
 }
 const {Invoice}=await qboSandboxRead('invoice',invoiceId,event.account_id);
 if(Invoice?.Id!==invoiceId)return review('invoice_identity_review');
 const links=Invoice.LinkedTxn??[];
 if(!Array.isArray(links)||links.length>6||links.some((l:{TxnType:string})=>l.TxnType!=='Payment'))return review('credit_or_large_payment_history_review');
 if(type==='payment'&&!links.some((l:{TxnId:string})=>l.TxnId===event.entity_id))return review('missing_reciprocal_payment_link');
 const payments=[];
 for(const link of links){
  const {Payment}=await qboSandboxRead('payment',link.TxnId,event.account_id);
  if(Payment?.Id!==link.TxnId)return review('payment_identity_review');
  payments.push(Payment);
 }
 return qboInvoiceSnapshot(Invoice,payments);
}
type ReservationRow={id:string;kind:string;state:string;currency:string;required_cents:string|number|null;hold_expires_at:Date|null;contract_required:boolean;contract_accepted_at:Date|null;provider:string;provider_account_id:string;reference:string;all_held:boolean};
export async function reviewNextSandboxPayment() {
 // No outbound provider writes or calendar updates. This function never calls apply_payment.
 if(process.env.HORSEHEAD_WEBHOOK_INGEST_MODE!=='sandbox'||
   process.env.NEXT_PUBLIC_SITE_LIVE!=='false'||process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE!=='false'||
     process.env.HORSEHEAD_SMS_MODE!=='shadow'||process.env.HORSEHEAD_SEND_MODE!=='shadow'||process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS!=='false')return 'disabled';
 const [event]=await database()<Inbox[]>`select provider,account_id,event_id,event_type,entity_id from pms_private.webhook_inbox where state='pending' order by received_at limit 1`;
 if(!event)return 'empty';
 let snapshot:Snapshot;
 try{
  snapshot=event.provider==='stripe'?await readStripeSnapshot(event,process.env.STRIPE_SECRET_KEY??'',process.env.STRIPE_SANDBOX_ACCOUNT_ID??''):await readQuickBooks(event);
 }catch{return 'provider_read_failed';} // Keep queued; no fabricated payment result.
 const processed=await database().begin(async tx=>{
  const [locked]=await tx`select event_id from pms_private.webhook_inbox where provider=${event.provider} and account_id=${event.account_id} and event_id=${event.event_id} and state='pending' for update`;
  if(!locked)return false;
  const refs=snapshot.reference?await tx<ReservationRow[]>`select r.id,r.kind,r.state,r.currency,r.required_cents,r.hold_expires_at,r.contract_required,r.contract_accepted_at,p.provider,p.provider_account_id,p.reference,
    (exists(select 1 from pms_private.allocation a where a.reservation_id=r.id) and not exists(select 1 from pms_private.allocation a where a.reservation_id=r.id and a.state<>'held')) as all_held
    from pms_private.payment_reference p join pms_private.reservation r on r.id=p.reservation_id
    where p.provider=${event.provider} and p.provider_account_id=${event.account_id} and p.reference=${snapshot.reference}`:[];
  const row=refs[0];
  const booking=row?{kind:row.kind,state:row.state,currency:row.currency,requiredCents:Number(row.required_cents),holdExpiresAt:row.hold_expires_at?.toISOString(),contractRequired:row.contract_required,contractAcceptedAt:row.contract_accepted_at?.toISOString(),paymentProvider:row.provider,providerAccountId:row.provider_account_id,paymentReference:row.reference}:null;
  let result=compareShadowPayment(booking,snapshot,{provider:event.provider,account:event.account_id},new Date().toISOString());
  if(result.outcome==='would_confirm'&&(!row?.all_held||event.provider==='quickbooks'))result={outcome:'review',reason:event.provider==='quickbooks'?'recorded_invoice_payment_requires_settlement_policy':'allocation_review'};
  if(event.event_type.startsWith('charge.dispute.')||event.event_type==='charge.refunded')result={outcome:'review',reason:'refund_or_dispute_review'};
  await tx`insert into pms_private.shadow_payment_review(provider,account_id,event_id,payment_reference,reservation_id,currency,verified_cents,outcome,reason)
   values(${event.provider},${event.account_id},${event.event_id},${snapshot.reference},${row?.id??null},${snapshot.currency},${snapshot.netPaidCents},${result.outcome},${result.reason}) on conflict do nothing`;
  await tx`update pms_private.webhook_inbox set state=${result.outcome==='review'||result.outcome==='not_linked'?'review':'processed'} where provider=${event.provider} and account_id=${event.account_id} and event_id=${event.event_id}`;
  return true;
 });
 return processed?'shadow_reviewed':'already_handled';
}
