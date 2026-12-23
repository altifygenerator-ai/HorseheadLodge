import {database,inventoryLock} from '@/lib/venue/db';
import {parseCalendar,validFeed} from './feed';
import {pinnedCalendarReadAllowed,channelSourceEditAllowed} from './calendar.mjs';
export const allowed=()=>process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration';
export async function refresh(resource:string,provider:string,url:string,replace=false,expectedUrl?:string|null){
 // Transition source is provisioned only from previously verified pinned Hostaway feeds.
 // It cannot be changed by the ordinary owner URL form or sent to Hostaway.
 if(replace?!channelSourceEditAllowed(provider):!pinnedCalendarReadAllowed())throw Error('Calendar refresh unavailable');
 const sql=database();
 try{
 const r=await fetch(validFeed(provider,url),{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!r.ok||!r.body)throw Error('Feed unavailable');
 const reader=r.body.getReader(),decoder=new TextDecoder();
 let raw='';
 for(;;){const {done,value}=await reader.read();if(done)break;raw+=decoder.decode(value,{stream:true});if(raw.length>2000000){await reader.cancel();throw Error('Too large')}}
 const rows=parseCalendar(raw+decoder.decode());
 await sql.begin(async tx=>{
  await inventoryLock(tx);
  const [feed]=await tx`select url from pms_private.lodge_feeds where resource_id=${resource} and provider=${provider} for update`;
  if(!feed||(replace?expectedUrl===undefined||feed.url!==expectedUrl:feed.url!==url))throw Error('Source changed');
  const [old]=await tx`select count(*)::int n from pms_private.lodge_busy where resource_id=${resource} and provider=${provider}`;
  if(old.n>0&&!rows.length)throw Error('Empty calendar needs review');
  await tx`delete from pms_private.lodge_busy where resource_id=${resource} and provider=${provider}`;
  if(rows.length)await tx`insert into pms_private.lodge_busy ${tx(rows.map(r=>({resource_id:resource,provider,uid:r.uid,first_day:r.start,last_day:r.end})))}`;
  await tx`update pms_private.lodge_feeds set url=${url},checked_at=now(),attempted_at=now(),problem=false where resource_id=${resource} and provider=${provider}`;
 });
 return true
 }catch{
 await sql`update pms_private.lodge_feeds set attempted_at=now(),problem=true where resource_id=${resource} and provider=${provider} and (url=${url} or url is null)`;
 return false
 }
}
export async function pullDue(){
 if(!pinnedCalendarReadAllowed())return;
 const feeds=await database()`select resource_id,provider,url from pms_private.lodge_feeds where url is not null and (attempted_at is null or attempted_at<now()-interval '12 minutes') order by attempted_at nulls first limit 24`;
 for(let i=0;i<feeds.length;i+=6)await Promise.allSettled(feeds.slice(i,i+6).map(f=>refresh(f.resource_id,f.provider,f.url)));
}
