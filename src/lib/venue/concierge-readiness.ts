import {database} from './db';
import {interpret} from './concierge';
import {openAIReadOnlyProbe} from '../pms/sandbox-provider.mjs';
import {runReadinessProbe} from './concierge-readiness-policy.mjs';

/** One diagnostic for the prelaunch review. No guest input, draft, job, message, or provider mutation. */
export async function checkConciergeReadiness(){
 const sql=database();
 const key='concierge_synthetic_readiness_v1';
 return runReadinessProbe({
  env:process.env,
  claim:async()=>Boolean((await sql`insert into public.venue_integration_health(key,status)
   values(${key},'checking_once') on conflict(key) do nothing returning key`).length),
  read:(model:string)=>openAIReadOnlyProbe(process.env.OPENAI_API_KEY??'',fetch,model),
  synthetic:()=>interpret('',true),
  record:async(status:string)=>{await sql`update public.venue_integration_health set status=${status},checked_at=now() where key=${key} and status='checking_once'`;},
 });
}
