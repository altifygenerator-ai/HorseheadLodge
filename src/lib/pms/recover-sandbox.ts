import {database} from '@/lib/venue/db';
import {checkoutConfig,validRunId,findTestEvent,refundTestPayment} from './sandbox-checkout.mjs';
import {qboConfig,bridgeRequest} from './qbo-sandbox';
import {qboInvoiceSnapshot} from './shadow-payment.mjs';

export async function recoverSandbox(email:string,run:string,refund:boolean){
 const cfg=checkoutConfig(process.env);
 if(!cfg||!validRunId(run)||process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS!=='false'||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')return 'disabled';
 const sql=database();
 const [r]=await sql`select * from pms_private.sandbox_checkout_run where id=${run} and staff_email=${email} and account_id=${cfg.account} and amount_cents=100`;
 if(!r?.payment_intent_id||!r.session_id)return 'recovery_review';
 if(refund){
  // Permanently quarantine this run before sending a test refund. The accounting
  // bridge locks the same row and cannot post a quarantined receipt.
  const locked=await sql.begin(async tx=>{
   const [row]=await tx`select * from pms_private.sandbox_checkout_run where id=${run} and payment_intent_id=${r.payment_intent_id}
    and stripe_history_at is not null and (outcome='paid_waiting_webhook' or refund_started_at is not null) for update`;
   if(!row||(!row.refund_id&&row.refund_started_at&&Date.now()-Number(row.refund_started_at)>3600000))return null;
   const [used]=await tx`select 1 from pms_private.sandbox_bridge where run_id=${run} or intent_id=${r.payment_intent_id}`;
   if(used)return null;
   await tx`update pms_private.sandbox_checkout_run set refund_started_at=coalesce(refund_started_at,now()),outcome='review',reason='sandbox_refund_review' where id=${run}`;
   return row;
  });
  if(!locked)return 'recovery_review';
  const result=await refundTestPayment(cfg,run,r.session_id,r.payment_intent_id,locked.refund_id);
  await sql`update pms_private.sandbox_checkout_run set refund_id=${result.id},refund_verified_at=case when ${result.verified} then now() else null end,
    checked_at=now(),reason=${result.verified?'sandbox_refund_verified':'sandbox_refund_review'} where id=${run}`;
  return result.verified?'refund_verified':'recovery_review';
 }
 if(r.refund_started_at)return 'recovery_review';
 const event=await findTestEvent(cfg,run,r.session_id,r.payment_intent_id,+r.created_at);
 await sql`update pms_private.sandbox_checkout_run set stripe_history_id=${event},stripe_history_at=now() where id=${run} and refund_started_at is null`;
 const [b]=await sql`select * from pms_private.sandbox_bridge where run_id=${run}`;
 if(!b)return 'stripe_recovered';
 const q=qboConfig();
 if(!q||q.realm!==b.realm_id||b.account_id!==cfg.account||b.intent_id!==r.payment_intent_id||!b.payment_id||!b.invoice_id)return 'recovery_review';
 const invoice=await bridgeRequest(q.realm,'Invoice',b.invoice_id);
 const payment=await bridgeRequest(q.realm,'Payment',b.payment_id);
 const ref='HH'+run.replaceAll('-','').slice(0,16);
 const snapshot=qboInvoiceSnapshot(invoice,[payment]);
 if(invoice.CustomerRef?.value!==b.customer_id||invoice.DocNumber!==ref||payment.PaymentRefNum!==ref||invoice.TotalAmt!==1||invoice.Balance!==0||
   payment.TotalAmt!==1||payment.UnappliedAmt!==0||snapshot.reason||snapshot.netPaidCents!==100)return 'recovery_review';
 await sql`update pms_private.sandbox_checkout_run set books_read_at=now() where id=${run}`;
 return 'books_recovered';
}
