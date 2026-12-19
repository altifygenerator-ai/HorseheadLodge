import { cookies } from 'next/headers';
import { database } from '@/lib/venue/db';
import { matchingState,stateHash } from '@/lib/pms/sandbox-provider.mjs';
import { exchangeSandboxCode,qboConfig } from '@/lib/pms/qbo-sandbox';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function GET(request:Request) {
  const cfg=qboConfig();if(!cfg)return new Response(null,{status:503});
  const url=new URL(request.url);
  if(url.origin!==cfg.origin)return new Response(null,{status:400});
  const jar=await cookies(),browserState=jar.get('horsehead-qbo-state')?.value??'';
  jar.set('horsehead-qbo-state','',{path:'/api/quickbooks/callback',httpOnly:true,secure:true,sameSite:'lax',maxAge:0});
  const done=(result:string)=>new Response(null,{status:303,headers:{Location:cfg.origin+'/operations/integrations?result='+result,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  const state=url.searchParams.get('state')??'',code=url.searchParams.get('code')??'';
  if(!matchingState(state,browserState)||url.searchParams.get('realmId')!==cfg.realm||!code||code.length>2048||url.searchParams.has('error'))return done('authorization_rejected');
  try {
    const [attempt]=await database()`delete from pms_private.qbo_oauth_attempt a using public.venue_staff_users u
      where a.state_hash=${stateHash(state)} and a.expires_at>now() and u.email=a.staff_email and u.enabled and u.role='owner' and u.session_version=a.staff_version returning a.state_hash`;
    if(!attempt)return done('authorization_rejected');
    await exchangeSandboxCode(cfg,code);
    return done('sandbox_connected');
  }catch{return done('authorization_failed');}
}
