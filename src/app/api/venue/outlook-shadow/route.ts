import {sameSecret} from '@/lib/venue/access';
import {previewShadowAllowed,previewShadowStart} from '@/lib/venue/outlook-shadow';
import {pollMailbox} from '@/lib/venue/worker';

export const dynamic='force-dynamic';
export const maxDuration=60;
// Dedicated staging scheduler target. Never runs messaging/AI jobs or calendar writes.
export async function GET(request:Request){
  if(!previewShadowAllowed())return new Response(null,{status:404});
  const bearer=request.headers.get('authorization')?.replace(/^Bearer /i,'')??'';
  if(!sameSecret(bearer,process.env.CRON_SECRET))return new Response(null,{status:401});
  try{
    if(!await previewShadowStart())return Response.json({status:'paused'});
    return Response.json({status:'checked',ingested:await pollMailbox()});
  }catch{return Response.json({status:'review'},{status:503});}
}
