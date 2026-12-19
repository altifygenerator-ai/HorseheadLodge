import {redirect} from 'next/navigation';
import Link from 'next/link';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {publishedCalendar} from '@/lib/venue/published-calendar';
import {span,step,validDay} from '@/lib/pms/calendar.mjs';
import {changeBlock} from './actions';
import styles from './schedule.module.css';

export const dynamic='force-dynamic';
export const metadata={title:'Inventory calendar',robots:{index:false,follow:false}};
const fmt=(d:string)=>new Date(d).toLocaleDateString('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'});
const link=(day:string,view:string)=>'/operations/calendar?day='+day+'&view='+view;
const notices:Record<string,string>={invalid:'Choose one or more inactive units and a stay of 1 to 31 nights.',added:'Test block added. No customer booking was made.',released:'Test block released.',missing:'Block already released or unavailable.',conflict:'Dates overlap an existing block or event. No changes made.',error:'Could not save. Check the calendar before retrying.'};
async function loadCalendar(start:string,end:string){
 const sql=database();
 type Row=Record<string,any>;
 const [data]=await sql<{units:Row[],entries:Row[],events:Row[],imported:Row[]}[]>`select coalesce((select json_agg(v) from (select id,name,active from pms_private.resource union all select resource_id,name,false from pms_private.desk_units d where not exists(select from pms_private.resource r where r.id=d.resource_id) order by id) v),'[]'::json) as units,
coalesce((select json_agg(v) from (select resource_id,arrival::text as first_day,departure::text as last_day,'Test' as status,batch,actor
   from pms_private.rehearsal_block where released_at is null and arrival<${end}::date and departure>${start}::date
   union all select resource_id,start_date::text,end_date::text,state,null,null from pms_private.allocation
   where state in ('held','confirmed','external','maintenance') and start_date<${end}::date and end_date>${start}::date) v),'[]'::json) as entries,
coalesce((select json_agg(v) from (select resource_id,first_day::text,last_day::text,label as status from pms_private.desk_nights where first_day<${end}::date and last_day>=${start}::date order by first_day) v),'[]'::json) as imported,
coalesce((select json_agg(v) from (select * from (
    select starts_at,ends_at,label from pms_private.desk_events union all select starts_at,ends_at,'Event · '||state as label from venue_event_windows where state<>'open'
    union all select starts_at,ends_at,'Tour · '||status from venue_tours where status in ('scheduled','confirmed','attended')
   ) events where starts_at<(${end}::date::timestamp at time zone 'America/Chicago') and ends_at>(${start}::date::timestamp at time zone 'America/Chicago') order by starts_at) v),'[]'::json) as events`;
 return data;
}
export default async function Calendar({searchParams}:{searchParams:Promise<{day?:string;view?:string;result?:string}>}){
 const user=await currentStaff();
 if(!user||user.role!=='owner'||user.email==='bootstrap'||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')redirect('/operations');
 const q=await searchParams;
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date());
 const day=q.day&&validDay(q.day)?q.day:today;
 const view=q.view==='day'||q.view==='week'?q.view:'month';
 const {days,start,end,prev}=span(day,view);
 const records=await loadCalendar(start,end).catch(err=>{console.error('Inventory query failed',String(err?.code||'unknown').slice(0,20));return null});
 if(!records)return <section className="content-width venue-tool"><h1>Inventory unavailable</h1><p>Calendar records could not be loaded. Check source calendars before making any commitments.</p><Link href="/operations">Back to operations</Link></section>;
 const {units,entries,events,imported}=records;
 const archive=publishedCalendar.windows.filter(w=>w.start<end&&w.end>=start);
 const batches=Array.from(new Set(entries.filter(e=>e.batch&&e.actor===user.email).map(e=>String(e.batch))));
 const clock=(d:Date)=>d.toLocaleString('en-US',{timeZone:'America/Chicago',dateStyle:'medium',timeStyle:'short'});
 return <section className={styles.wrap}>
 <Link href="/operations">← Venue operations</Link>
 <h1>Inventory calendar</h1>
 <p className={styles.note}><strong>Preview · December 18, 2026 import.</strong> Blank dates are unverified. Check Hostaway and the wedding ledger before promising availability. Times are local to the lodge.</p>
 {q.result&&Object.hasOwn(notices,q.result)&&<p role="status">{notices[q.result]}</p>}
 <div className={styles.bar}>
 <Link href={link(prev,view)} aria-label="Previous period">‹</Link>
 <strong>{view==='month'?new Date(start).toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'}):fmt(start)+(view==='week'?' – '+fmt(step(end,-1)):'')+', '+day.slice(0,4)}</strong>
 <Link href={link(end,view)} aria-label="Next period">›</Link>
 <Link href={link(today,view)}>Today</Link>
 {['day','week','month'].map(v=><Link key={v} href={link(day,v)} aria-current={view===v?'page':undefined}>{v}</Link>)}
 </div>
 <Link href="/operations/stays">Search stays and invoices</Link>
 <h2>Arrivals and departures</h2>
 {days.map(d=>{
 const moves=imported.filter(e=>e.status.startsWith('Stay #')&&(e.first_day===d||e.last_day===d)).sort((a,b)=>Number(a.first_day===d)-Number(b.first_day===d));
 return moves.length?<details key={d} open={view==='day'}><summary>{fmt(d)} · {moves.length} arrivals or departures</summary>{moves.map(e=><p key={e.status}>{e.last_day===d?'Checkout':'Arrival'} · {units.find(u=>u.id===e.resource_id)?.name} · <Link href={'/operations/stays?ref='+encodeURIComponent(e.status.slice(6))}>{e.status}</Link></p>)}</details>:null;
 })}
 <div className={styles.scroll} tabIndex={0} role="region" aria-label="Inventory by night">
 <table><thead><tr><th>Night</th>{units.map(u=><th key={u.id}>{u.name}</th>)}</tr></thead>
 <tbody>{days.map(d=><tr key={d} aria-current={d===today?'date':undefined}>
 <th scope="row"><Link href={link(d,'day')}>{fmt(d)}</Link></th>
 {units.map(u=>{const hits=[...entries,...imported].filter(e=>e.resource_id===u.id&&e.first_day<=d&&e.last_day>d);
 return <td key={u.id} data-used={hits.length>0}>{hits.length?hits.map(e=>e.status).join(', '):'—'}</td>})}
 </tr>)}</tbody></table></div>
 <p>— Unverified · Departure day is excluded. Select a date for a single night.</p>
 <h2>Venue events and tours</h2>
 {events.length?events.map((e,i)=><p key={i}>{e.label} · {clock(new Date(e.starts_at))} – {clock(new Date(e.ends_at))}</p>):<p>No recorded events or tours in this period. Verify changes in Outlook.</p>}
 <h2>Test a group block</h2>
 <p>Shop House and Enclave are view only. Use up to 31 nights. Select every affected space, including any cabins needed for a wedding. A conflict rejects the entire group. Test blocks remain until released.</p>
 <form action={changeBlock}>
 <div className={styles.bar}><label>Arrival <input name="arrival" type="date" defaultValue={day} required/></label><label>Departure <input name="departure" type="date" defaultValue={step(day,1)} required/></label></div>
 <fieldset><legend>Include these spaces</legend>{units.filter(u=>!['shop-house','enclave'].includes(u.id)).map(u=><label key={u.id}><input type="checkbox" name="resource" value={u.id} disabled={u.active}/> {u.name}</label>)}</fieldset>
 <button>Add test block</button></form>
 {batches.map(b=>{const rows=entries.filter(e=>e.batch===b);return <form className={styles.bar} key={b} action={changeBlock}>
 <input type="hidden" name="day" value={day}/><input type="hidden" name="release" value={b}/>
 <span>{rows[0].first_day} to {rows[0].last_day} · {rows.map(e=>units.find(u=>u.id===e.resource_id)?.name).join(', ')}</span><button>Release group</button></form>})}
 <details><summary>Historical package dates · {archive.length} in view</summary>
 <p>Published {publishedCalendar.capturedOn}. These are archived offers. They never block inventory or set rates.</p>
 {archive.map((w,i)=><p key={i}>{w.start} – {w.end} · Website ${w.priceCents/100}{w.otherVenueXDayTagCents?.length?' · Check VenueX day tags $'+w.otherVenueXDayTagCents.map(n=>n/100).join(', $'):''}</p>)}</details>
 </section>;
}
