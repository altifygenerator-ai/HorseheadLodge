import {coexistenceAllowed} from '@/lib/venue/public-shadow-policy.mjs';
import {after} from 'next/server';
import {pullDue} from '@/lib/pms/pull';
import {sameSecret} from '@/lib/venue/access';
import {previewShadowAllowed,previewShadowStart} from '@/lib/venue/outlook-shadow';
import {pollMailbox} from '@/lib/venue/worker';
import {database} from '@/lib/venue/db';
import {checkConciergeReadiness} from '@/lib/venue/concierge-readiness';

export const dynamic='force-dynamic';
export const maxDuration=60;
async function schedulerHealth(status:string){
  await database()`insert into public.venue_integration_health(key,status)
    values('outlook_scheduler_last',${status})
    on conflict(key) do update set status=excluded.status,checked_at=now()`;
}
// Dedicated staging scheduler target. Never runs messaging/AI jobs or calendar writes.
export async function GET(request:Request){
  const coexist=coexistenceAllowed();
  if(!previewShadowAllowed()&&!coexist)return new Response(null,{status:404});
  const bearer=request.headers.get('authorization')?.replace(/^Bearer /i,'')??'';
  if(!sameSecret(bearer,process.env.CRON_SECRET))return new Response(null,{status:401});
  try{
    // Pinned calendar imports remain independent of Outlook pause/failure.
    if(coexist)after(async()=>{await pullDue()});
    if(!previewShadowAllowed()){await schedulerHealth('review');return Response.json({status:'review'},{status:503});}
    if(!await previewShadowStart()){
      await schedulerHealth('paused');
      return Response.json({status:'paused'});
    }
    if(!coexist)after(async()=>{await pullDue()});
    // A one-time synthetic classifier check, never a customer message/job.
    if(!coexist)after(async()=>{try{await checkConciergeReadiness()}catch{/* No impact to Outlook. */}});
    const ingested=await pollMailbox('scheduler');
    await schedulerHealth('checked; imported='+ingested);
    return Response.json({status:'checked',ingested});
  }catch{
    try{await schedulerHealth('review');}catch{/* Keep the endpoint failed if diagnostics storage is unavailable. */}
    return Response.json({status:'review'},{status:503});
  }
}

