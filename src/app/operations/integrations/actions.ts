'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { currentStaff } from '@/lib/venue/access';
import { database } from '@/lib/venue/db';
import { oauthState,stateHash,qboAuthorizationUrl,stripeReadOnlyProbe } from '@/lib/pms/sandbox-provider.mjs';
import { startSandboxCheckout,verifySandboxCheckout } from '@/lib/pms/sandbox-checkout-server';
import { reviewNextSandboxPayment } from '@/lib/pms/shadow-worker';
import { qboConfig,probeQboSandbox } from '@/lib/pms/qbo-sandbox';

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
export async function runIntegrationChecks() {
  await owner();
  if(process.env.NEXT_PUBLIC_SITE_LIVE==='true'||process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='true')redirect('/operations/integrations?result=disabled');
  const mode=process.env.HORSEHEAD_STRIPE_PROBE_MODE;
  const stripe=mode==='sandbox'||mode==='shadow'
    ?await stripeReadOnlyProbe(mode==='sandbox'?process.env.STRIPE_SECRET_KEY??'':process.env.STRIPE_SHADOW_READ_KEY??'',
      mode==='sandbox'?process.env.STRIPE_SANDBOX_ACCOUNT_ID??'':process.env.STRIPE_SHADOW_ACCOUNT_ID??'',mode):'disabled';
  const qbo=await probeQboSandbox();
  await database().begin(async tx=>{
    for(const [key,status] of [['stripe_read_only',stripe],['quickbooks_sandbox',qbo]])await tx`insert into public.venue_integration_health(key,status) values(${key},${status}) on conflict(key) do update set status=excluded.status,checked_at=now()`;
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
 catch{redirect('/operations/integrations?result=checkout_start_failed');}
 redirect(url);
}
export async function checkSandboxCheckout(form:FormData){
 const staff=await owner();
 try{await verifySandboxCheckout(staff.email,String(form.get('runId')??''));}
 catch{redirect('/operations/integrations?result=checkout_check_failed');}
 redirect('/operations/integrations?result=checkout_checked');
}
