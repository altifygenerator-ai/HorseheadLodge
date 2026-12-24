'use server';
import {checkoutConfig,routeSandboxStripe} from '@/lib/pms/sandbox-checkout.mjs';
import {previewChecks} from '@/lib/pms/preview-checks';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { currentStaff } from '@/lib/venue/access';
import { database } from '@/lib/venue/db';
import { oauthState,stateHash,qboAuthorizationUrl,stripeReadOnlyProbe,openAIReadOnlyProbe,sandboxWebhookTransportProbes } from '@/lib/pms/sandbox-provider.mjs';
import { startSandboxCheckout,verifySandboxCheckout } from '@/lib/pms/sandbox-checkout-server';
import { reviewNextSandboxPayment } from '@/lib/pms/shadow-worker';
import { qboConfig,probeInvoiceAllocation,probeQboSandbox } from '@/lib/pms/qbo-sandbox';

async function owner() {
  const staff=await currentStaff();if(!staff||staff.role!=='owner'||staff.email==='bootstrap')redirect('/operations');
  return staff;
}
export async function connectQboSandbox() {
  const staff=await owner(),cfg=qboConfig();
  if(!cfg)redirect('/operations/integrations?result=not_configured');
  const state=oauthState();
  await database().begin(async tx=>{
    await tx`delete from pms_private.qbo_oauth_attempt where expires_at<=now() or staff_email=${staff.email}`;
    await tx`insert into pms_private.qbo_oauth_attempt(state_hash,staff_email,staff_version,expires_at)
      values(${stateHash(state)},${staff.email},${staff.session_version},now()+interval '10 minutes')`;
  });
  (await cookies()).set('horsehead-qbo-state',state,{path:'/api/quickbooks/callback',httpOnly:true,secure:true,sameSite:'lax',maxAge:600});
  redirect(qboAuthorizationUrl(cfg.clientId,cfg.origin,state));
}
async function probeTransport(){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration'||process.env.HORSEHEAD_WEBHOOK_INGEST_MODE!=='sandbox'||!qboConfig()||process.env.HORSEHEAD_STRIPE_PROBE_MODE!=='sandbox')
  return {stripe_webhook_transport:'disabled',quickbooks_webhook_transport:'disabled'};
 return sandboxWebhookTransportProbes(process.env,async(url,init)=>{
  const path=new URL(String(url)).pathname;
  if(!['/api/webhooks/stripe','/api/webhooks/quickbooks'].includes(path))throw Error('unrecognized_provider');
  return fetch('https://jfvogwrrvvgzllnrxkgn.supabase.co/functions/v1/horsehead-sandbox'+path.slice('/api/webhooks'.length),init);
 });
}
export async function runIntegrationChecks() {
  await owner();
  if(process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS!=='false'||process.env.NEXT_PUBLIC_SITE_LIVE!=='false'||process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE!=='false'||process.env.HORSEHEAD_SEND_MODE!=='shadow'||process.env.HORSEHEAD_SMS_MODE!=='shadow')redirect('/operations/integrations?result=disabled');
  const [db]=await database()`select current_user in ('horsehead_app','horsehead_production') and pg_has_role(current_user,to_regrole('horsehead_runtime'),'USAGE') and row_security_active('pms_private.webhook_inbox'::regclass) and row_security_active('public.venue_staff_users'::regclass) as restricted`;
  const [stripe,qbo,openai,transport]=db?.restricted?await Promise.all([
    process.env.HORSEHEAD_STRIPE_PROBE_MODE==='sandbox'?stripeReadOnlyProbe(process.env.STRIPE_SECRET_KEY??'',process.env.STRIPE_SANDBOX_ACCOUNT_ID??'','sandbox'):'disabled',
    probeQboSandbox(),
    openAIReadOnlyProbe(process.env.OPENAI_API_KEY??'',fetch,process.env.HORSEHEAD_OPENAI_MODEL??''),
    probeTransport()
  ]):['disabled','disabled','disabled',{stripe_webhook_transport:'disabled',quickbooks_webhook_transport:'disabled'}] as const;
  const settings=Object.fromEntries(previewChecks().map(s=>['config_'+s.key,s.status]));
  const sample=qbo==='verified_read_only'?await probeInvoiceAllocation():'not_tested';
  const checks={...settings,quickbooks_sample:sample,database_runtime:db?.restricted?'restricted_runtime_verified':'unexpected_database_role',stripe_read_only:stripe,quickbooks_sandbox:qbo,openai_read_only:openai,...transport};
  await database().begin(async tx=>{
    await tx`insert into public.venue_integration_health(key,status) select * from jsonb_each_text(${JSON.stringify(checks)}::text::jsonb) on conflict(key) do update set status=excluded.status,checked_at=now()`;
  });
  redirect('/operations/integrations?result=checks_completed');
}

export async function reviewSandboxEvent(){
 await owner();
 let result:string;
 try{result=await reviewNextSandboxPayment();}catch{result='review_failed';}
 redirect('/operations/integrations?result='+result);
}

export async function createSandboxCheckout(form:FormData){
 const staff=await owner();
 let url:string;
 try{url=await startSandboxCheckout(staff.email,String(form.get('runId')??''));}
 catch(e){
  const msg=e instanceof Error?e.message:'';
  const reason=/^stripe_(read|session)_[45]\d{2}(_[a-z_]{1,65})?$/.test(msg)||['checkout_identity_review','checkout_not_open','checkout_url_review','account_mismatch','test_session_mismatch','test_checkout_already_started','sandbox_not_configured','test_run_expired_or_mismatch'].includes(msg)?msg:'connection_or_storage';
  redirect('/operations/integrations?result=checkout_start_failed&stage='+reason);
 }
 redirect(url);
}
export async function checkSandboxCheckout(form:FormData){
 const staff=await owner();
 try{await verifySandboxCheckout(staff.email,String(form.get('runId')??''));}
 catch{redirect('/operations/integrations?result=checkout_check_failed');}
 redirect('/operations/integrations?result=checkout_checked');
}

export async function routeStripe(){
 await owner();
 const cfg=checkoutConfig(process.env);
 if(!cfg||!qboConfig()||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')redirect('/operations/integrations?result=disabled');
 let result='destination_failed';
 try{
  const probe=await probeTransport();
  if(probe.stripe_webhook_transport==='signed_transport_verified')result=await routeSandboxStripe(cfg);
 }catch{/* No provider details in public logs. */}
 redirect('/operations/integrations?result='+result);
}

export async function testBridge(form:FormData){
 const staff=await owner();
 let result='bridge_review';
 try{
  const {runBridge}=await import('@/lib/pms/run-bridge');
  result=await runBridge(staff.email,String(form.get('runId')??''));
 }catch{/* No provider response or credentials in logs. */}
 redirect('/operations/integrations?result='+result);
}
export async function testSplit(form:FormData){
 const staff=await owner();
 let result='bridge_review';
 try{
  const {runSplit}=await import('@/lib/pms/run-bridge');
  result=await runSplit(staff.email,String(form.get('runId')??''));
 }catch{/* Keep provider details private. */}
 redirect('/operations/integrations?result='+result);
}
export async function recoverRun(form:FormData){
 const staff=await owner();
 let result='recovery_review';
 try{
  const {recoverSandbox}=await import('@/lib/pms/recover-sandbox');
  result=await recoverSandbox(staff.email,String(form.get('runId')??''),form.get('operation')==='refund');
 }catch{/* Keep raw provider errors private. */}
 redirect('/operations/integrations?result='+result);
}
export async function financeTest(form:FormData){
 const staff=await owner();
 let result='finance_review';
 try{
  const {runFinanceTest}=await import('@/lib/pms/finance-test');
  result=await runFinanceTest(String(form.get('kind')??''),staff.email);
 }catch(e){
  if(e instanceof Error&&/^(qbo_[a-z]+_\d+|stripe_(session|read)_\d+(_[a-z_]+)?)$/.test(e.message))result='finance_review&stage='+e.message;
 }
 redirect('/operations/integrations?result='+result);
}
