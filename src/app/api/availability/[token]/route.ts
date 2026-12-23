import {database} from '@/lib/venue/db';
import {allowed} from '@/lib/pms/pull';
import {exportCalendar,transitionProvider} from '@/lib/pms/feed';
export const dynamic='force-dynamic';
export async function GET(_:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params;
 if(!allowed()||!/^\w{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.ics$/.test(token)||!/^[0-9a-f-]+\.ics$/.test(token))return new Response(null,{status:404});
 const sql=database();
 const [feed]=await sql`select resource_id,provider from pms_private.lodge_feeds where token=${token.slice(0,-4)}::uuid`;
 if(!feed||feed.provider===transitionProvider)return new Response(null,{status:404});
 const rows=await sql<{uid:string;start:string;end:string}[]>`select distinct on (a,b) uid,a::text as start,b::text as end from (
 select id::text uid,start_date a,end_date b from pms_private.lodge_export where resource_id=${feed.resource_id} and provider<>${feed.provider}
 union all select uid,first_day,last_day from pms_private.lodge_busy where resource_id=${feed.resource_id} and provider<>${feed.provider}
 union all select 'closure-'||id,arrival,departure from pms_private.desk_closed where resource_id=${feed.resource_id} and departure is not null
 union all select 'held-'||batch,arrival,departure from pms_private.rehearsal_block where resource_id=${feed.resource_id} and released_at is null
 ) nights where b>=(now() at time zone 'America/Chicago')::date order by a,b,uid`;
 return new Response(exportCalendar(rows),{headers:{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'private, no-store','X-Robots-Tag':'noindex'}});
}

