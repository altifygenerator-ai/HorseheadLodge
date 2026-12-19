import {database} from '@/lib/venue/db';
import {checkoutConfig,createTestCheckout,readTestCheckout,reconcileTestDelivery,validRunId} from './sandbox-checkout.mjs';
type Run={id:string;staff_email:string;account_id:string;session_id:string|null;created_at:Date};
export async function startSandboxCheckout(staffEmail:string,runId:string) {
 const config=checkoutConfig(process.env);
 if(process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS!=='false'||!config||!validRunId(runId))throw Error('sandbox_not_configured');
 const run=await database().begin(async tx=>{
  await tx`insert into pms_private.sandbox_checkout_run(id,staff_email,account_id) values(${runId},${staffEmail},${config.account}) on conflict(id) do nothing`;
  const [row]=await tx<Run[]>`select id,staff_email,account_id,session_id,created_at from pms_private.sandbox_checkout_run where id=${runId} for update`;
  if(!row||row.staff_email!==staffEmail||row.account_id!==config.account||Date.now()-+row.created_at>3600000)throw Error('test_run_expired_or_mismatch');
  // Refuse to reuse a completed start. If Stripe timed out before persistence, reuse the same idempotency key.
  if(row.session_id)throw Error('test_checkout_already_started');
  return row;
 });
 const checkout=await createTestCheckout(config,run.id);
 await database().begin(async tx=>{
  const [updated]=await tx`update pms_private.sandbox_checkout_run set session_id=${checkout.sessionId},outcome='checkout_open',reason='sandbox_session_created'
   where id=${run.id} and account_id=${config.account} and staff_email=${staffEmail} and (session_id is null or session_id=${checkout.sessionId}) returning id`;
  if(!updated)throw Error('test_session_mismatch');
 });
 return checkout.url;
}
export async function verifySandboxCheckout(staffEmail:string,runId:string) {
 const config=checkoutConfig(process.env);
 if(!config||!validRunId(runId))throw Error('sandbox_not_configured');
 const [run]=await database()<Run[]>`select id,staff_email,account_id,session_id,created_at from pms_private.sandbox_checkout_run where id=${runId} and staff_email=${staffEmail} and account_id=${config.account}`;
 if(!run?.session_id)throw Error('test_session_missing');
 // The browser return URL never proves payment; use canonical provider GETs.
 const result=await readTestCheckout(config,run.id,run.session_id);
 await database().begin(async tx=>{
  const [receipt]=result.paymentIntentId?await tx`select event_id from pms_private.webhook_inbox where provider='stripe' and account_id=${config.account}
    and ((event_type='checkout.session.completed' and entity_id=${run.session_id}) or (event_type='payment_intent.succeeded' and entity_id=${result.paymentIntentId})) limit 1`:[];
  const final=reconcileTestDelivery(result,Boolean(receipt));
  await tx`update pms_private.sandbox_checkout_run set outcome=${final.outcome},reason=${final.reason},payment_intent_id=coalesce(${final.paymentIntentId},payment_intent_id),checked_at=now()
   where id=${run.id} and staff_email=${staffEmail} and session_id=${run.session_id} and refund_started_at is null`;
 });
}
