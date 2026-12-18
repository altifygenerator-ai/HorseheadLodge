import {database} from './db';
import {busyTimes} from './graph';

export async function syncWindows(){
 const start=new Date(),end=new Date(+start+90*86400000);
 const windows=await busyTimes(start,end);
 if(windows.some(w=>!w.id||!(w.end>w.start)||w.end<=start||w.start>=end))throw Error('Invalid calendar');
 const rows=windows.map(w=>({ref:w.id,s:w.start.toISOString(),e:w.end.toISOString()}));
 if(new Set(rows.map(w=>w.ref)).size!==rows.length)throw Error('Ambiguous calendar');
 await database().begin(async tx=>{
   await tx`select pg_advisory_xact_lock(hashtext('outlook_preview_calendar'))`;
   if((await tx`select 1 from pms_private.outlook_run where finished_at>${start} and outcome='checked' limit 1`).length)throw Error('Overlapping scan');
   await tx`with current_rows as (
     select * from jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb) as r(ref text,s timestamptz,e timestamptz)
   ), prior as (
     update pms_private.outlook_window w set state=case when exists(select from current_rows where ref=w.external_id) then 'moved' else 'missing' end
     where w.starts_at<${end} and w.ends_at>${start} and state='busy'
       and not exists(select from current_rows where ref=w.external_id and s=w.starts_at and e=w.ends_at)
   )
   insert into pms_private.outlook_window(external_id,starts_at,ends_at,state,seen_at)
   select ref,s,e,'busy',${start} from current_rows
   on conflict(external_id,starts_at,ends_at) do update set state='busy',seen_at=excluded.seen_at`;
 });
 return rows.length;
}
