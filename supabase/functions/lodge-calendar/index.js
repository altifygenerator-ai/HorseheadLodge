import postgres from 'npm:postgres@3.4.7';
const sql=postgres(Deno.env.get('SUPABASE_DB_URL'),{max:2,prepare:false,idle_timeout:4,connect_timeout:4});
Deno.serve(async req=>{
const token=new URL(req.url).pathname.match(/\/lodge-calendar\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.ics$/)?.[1];
if(!token||!['HEAD','GET'].includes(req.method))return new Response(null,{status:404});
try{
const [f]=await sql`select resource_id,provider from pms_private.lodge_feeds where token=${token}::uuid`;
if(!f||f.provider==='Hostaway')return new Response(null,{status:404});
const rows=await sql`select distinct on(a,b) left(encode(extensions.digest(${token}||uid,'sha256'),'hex'),40) uid,to_char(a,'YYYYMMDD') first,to_char(b,'YYYYMMDD') last from (
select id::text uid,start_date a,end_date b from pms_private.lodge_export where resource_id=${f.resource_id} and provider<>${f.provider}
union all select uid,first_day,last_day from pms_private.lodge_busy where resource_id=${f.resource_id} and provider<>${f.provider}
union all select 'closure-'||id,arrival,coalesce(departure,greatest(arrival,current_date)+1095) from pms_private.desk_closed where resource_id=${f.resource_id}
) z where b>(now() at time zone 'America/Chicago')::date and b>a order by a,b,1`;
const stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
const ics=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Horsehead Lake Lodge//Availability//EN','CALSCALE:GREGORIAN',...rows.flatMap(r=>['BEGIN:VEVENT','UID:'+r.uid+'@horsehead-pms','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+r.first,'DTEND;VALUE=DATE:'+r.last,'SUMMARY:Unavailable','END:VEVENT']),'END:VCALENDAR',''].join('\r\n');
return new Response(req.method==='HEAD'?null:ics,{headers:{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
}catch{return new Response(null,{status:503})}
})
