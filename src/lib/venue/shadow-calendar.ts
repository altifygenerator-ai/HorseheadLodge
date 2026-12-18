import {database} from './db';
import {findTourEvents,threadActivity} from './graph';

export async function syncWindows(){
 const start=new Date(),end=new Date(+start+365*86400000);
 const windows=await findTourEvents(start,end,true);
 const tours=await database()<{legacy_key:string;name:string;starts_at:Date;ends_at:Date}[]>`
    select legacy_key,name,starts_at,ends_at from venue_legacy_tours where ends_at>${start} and starts_at<${end}`;
 const normalize=(v:string)=>v.trim().toLowerCase().replace(/\s+/g,' ');
 const match=(w:typeof windows[number])=>{
   const hits=tours.filter(t=>+t.starts_at===+w.start&&+t.ends_at===+w.end&&normalize(w.subject)===normalize(t.name)+' - appointment with horsehead lake lodge');
   return hits.length===1?hits[0].legacy_key:null;
 };
 if(windows.some(w=>!w.id||!(w.end>w.start)||w.end<=start||w.start>=end))throw Error('Invalid calendar');
 const rows=windows.map(w=>({tour:match(w),ref:w.id,s:w.start.toISOString(),e:w.end.toISOString()}));
 if(new Set(rows.map(w=>w.ref)).size!==rows.length)throw Error('Ambiguous calendar');
 await database().begin(async tx=>{
   await tx`select pg_advisory_xact_lock(hashtext('outlook_preview_calendar'))`;
   if((await tx`select 1 from pms_private.outlook_run where finished_at>${start} and outcome='checked' limit 1`).length)throw Error('Overlapping scan');
   await tx`with current_rows as (
     select * from jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb) as r(tour text,ref text,s timestamptz,e timestamptz)
   ), prior as (
     update pms_private.outlook_window w set state=case when exists(select from current_rows where ref=w.external_id) then 'moved' else 'missing' end
     where w.starts_at<${end} and w.ends_at>${start} and state='busy'
       and not exists(select from current_rows where ref=w.external_id and s=w.starts_at and e=w.ends_at)
   )
   insert into pms_private.outlook_window(external_id,starts_at,ends_at,state,seen_at,tour_key)
   select ref,s,e,'busy',${start},tour from current_rows
   on conflict(external_id,starts_at,ends_at) do update set state='busy',tour_key=excluded.tour_key,seen_at=excluded.seen_at`;
 });
 return rows.length;
}

export async function checkThreads(){
 const sql=database();
 const pending=await sql<{external_id:string;received_at:Date;thread_id:string|null}[]>`
   select external_id,received_at,thread_id from pms_private.outlook_capture
   where (thread_stop is null or thread_stop='Check unavailable') and received_at>now()-interval '30 days'
   order by thread_checked nulls first,received_at desc limit 4`;
 await Promise.all(pending.map(async m=>{
   try{
     const a=await threadActivity(m.external_id,m.received_at,m.thread_id??undefined);
     await sql`update pms_private.outlook_capture set thread_id=${a.thread},internet_id=coalesce(internet_id,${a.mid??null}),
       thread_stop=case when exists(select 1 from pms_private.outlook_capture other where other.thread_id=${a.thread} and other.external_id<>${m.external_id})
       then 'Multiple messages' else ${a.stop} end,thread_checked=now()
       where external_id=${m.external_id} and (thread_stop is null or thread_stop='Check unavailable')`;
   }catch{
     await sql`update pms_private.outlook_capture set thread_stop='Check unavailable',thread_checked=now()
       where external_id=${m.external_id} and (thread_stop is null or thread_stop='Check unavailable')`;
   }
 }));
}
