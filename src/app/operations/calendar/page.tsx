import {productionDesk} from '@/lib/venue/access';
import Timeline from './Timeline';
import {redirect} from 'next/navigation';
import Link from 'next/link';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {publishedCalendar} from '@/lib/venue/published-calendar';
import {span,step,validDay,transitionOverlay} from '@/lib/pms/calendar.mjs';
import {changeBlock} from './actions';
import styles from './schedule.module.css';

export const dynamic='force-dynamic';
export const metadata={title:'Lodge calendar',robots:{index:false,follow:false}};
const fmt=(d:string)=>new Date(d).toLocaleDateString('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'});
const link=(day:string,view:string)=>'/operations/calendar?day='+day+'&view='+view;
const notices:Record<string,string>={invalid:'Choose one or more inactive units and a stay of 1 to 31 nights.',added:'Preview hold added. No customer booking was made.',released:'Preview hold released.',missing:'Block already released or unavailable.',conflict:'Dates overlap an existing block or event. No changes made.',error:'Could not save. Check the calendar before retrying.'};
async function loadCalendar(start:string,end:string){
 const sql=database();
 type Row=Record<string,any>;
 const [data]=await sql<{units:Row[],entries:Row[],events:Row[],imported:Row[]}[]>`select * from pms_private.desk_period(${start}::date,${end}::date)`;
 const external=await sql<Row[]>`select resource_id,first_day::text,last_day::text,provider as status from pms_private.lodge_busy where first_day<${end}::date and last_day>${start}::date`;
 const held=await sql<Row[]>`select batch,party from pms_private.rehearsal_block where released_at is null and party is not null and arrival<${end}::date and departure>${start}::date`;
 for(const entry of data.entries){const hold=held.find(h=>h.batch===entry.batch);if(hold){entry.status='Wedding hold';entry.party=hold.party}}
 const closures=await sql<Row[]>`select resource_id,arrival::text first_day,coalesce(departure,'2099-12-31'::date)::text last_day,case when departure is null then 'Paused' else reason end status,detail as description from pms_private.desk_closed where arrival<${end}::date and (departure is null or departure>${start}::date)`;
 const transition=external.filter(r=>r.status==='Hostaway');
 const independent=external.filter(r=>r.status!=='Hostaway');
 const supplemental=transitionOverlay(transition,[...data.entries,...data.imported,...closures],start,end);
 data.entries.push(...independent,...supplemental,...closures);
 return data;
}
export default async function Calendar({searchParams}:{searchParams:Promise<{day?:string;view?:string;result?:string}>}){
 const user=await currentStaff();
 if(!user||user.email==='bootstrap'||(!productionDesk()&&(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')))redirect('/operations');
 const q=await searchParams;
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date());
 const day=q.day&&validDay(q.day)?q.day:today;
 const view=q.view==='day'||q.view==='week'?q.view:'month';
 const {days,start,end,prev}=span(day,view);
 let code='unknown'; const records=await loadCalendar(start,end).catch(err=>{code=String(err?.code||'unknown').replace(/[^A-Z0-9_]/g,'').slice(0,24)+' '+String(err?.message||'').match(/(?:permission denied for (?:table|view|schema|relation|function) \w+|relation "[\w.]+" does not exist|invalid input syntax for type \w+)/)?.[0];console.error('Inventory query failed',String(err?.code||'unknown').slice(0,20));return null});
 if(!records)return <section className="content-width venue-tool"><h1>Inventory unavailable</h1><p>Calendar records could not be loaded. {user.role==='owner'&&code} Check source calendars before making any commitments.</p><Link href="/operations">Back to operations</Link></section>;
 const {units,entries,events,imported}=records;
 const stays=await database()`select reservation_id,guest,channel,source_status,paid::text,remaining::text from pms_private.desk_stays left join pms_private.lodge_stay_guest on stay_id=reservation_id where arrival<${end}::text and departure>${start}::text`;
 const agenda=await database()`select * from pms_private.lodge_agenda where starts_at<(${end}::date::timestamp at time zone 'America/Chicago') and ends_at>(${start}::date::timestamp at time zone 'America/Chicago') order by starts_at`;
 const items=[...entries,...imported].filter(e=>e.first_day<end&&e.last_day>start).map(e=>{
 const ref=e.status.startsWith('Stay #')?e.status.slice(6):'';
 const r=stays.find(x=>String(x.reservation_id)===ref);
 return {unit:e.resource_id,start:e.first_day,end:e.last_day,label:e.description?e.status+' · '+e.description:e.status,guest:r?.guest||e.party||'',ref,type:ref?'Stay':e.party?'Wedding':'Block',status:r?.source_status||e.status,source:r?.channel==='airbnbOfficial'?'Airbnb':r?.channel||(e.batch?'Local hold':imported.includes(e)?'Hostaway':e.status),paid:r?.paid??null,balance:r?.remaining??null}
 });
 const archive=publishedCalendar.windows.filter(w=>w.start<end&&w.end>=start);
 const batches=Array.from(new Set(entries.filter(e=>e.batch&&e.actor===user.email).map(e=>String(e.batch))));
 const clock=(d:Date)=>d.toLocaleString('en-US',{timeZone:'America/Chicago',dateStyle:'medium',timeStyle:'short'});
 return <section className={styles.wrap}>

 <h1>Lodge calendar</h1>{user.role!=='staff'&&<><a href="/operations/availability">Manage cabin restrictions</a> · {user.role==="owner"&&<Link href="/operations/channels">Calendar connections</Link>}</>}
 <p className={styles.note}><strong>{productionDesk()?"Staff calendar · current PMS records":"Preview calendar"}</strong> Updated channel blocks supplement the imported records. Blank dates are unverified. Verify channel changes since import and check the wedding ledger before promising availability. Times are local to the lodge.</p>
 {q.result&&Object.hasOwn(notices,q.result)&&<p role="status">{notices[q.result]}</p>}
 <div className={styles.bar}>
 <Link href={link(prev,view)} aria-label="Previous period">‹</Link>
 <strong>{view==='month'?new Date(start).toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'}):fmt(start)+(view==='week'?' – '+fmt(step(end,-1)):'')+', '+day.slice(0,4)}</strong>
 <Link href={link(end,view)} aria-label="Next period">›</Link>
 <Link href={link(today,view)}>Today</Link>
 {['day','week','month'].map(v=><Link key={v} href={link(day,v)} aria-current={view===v?'page':undefined}>{v}</Link>)}
 </div>
 <form className="filters"><label>Go to date<input type="date" name="day" defaultValue={day} required/></label><input type="hidden" name="view" value={view}/><button>Go</button><Link href="/operations/stays">Search stays</Link>{user.role!=='staff'&&<a href={productionDesk()?'/operations/availability':'#wedding'}>Hold cabin dates</a>}</form>
 <Timeline key={start+view} units={units.map(u=>({id:u.id,name:u.name}))} items={items} days={days} today={today} focusDay={day}/>
 
 <details open={view!=='month'}><summary>Arrivals and departures</summary>
 {days.map(d=>{
 const moves=imported.filter(e=>e.status.startsWith('Stay #')&&(e.first_day===d||e.last_day===d)).sort((a,b)=>Number(a.first_day===d)-Number(b.first_day===d));
 return moves.length?<details key={d} open={view==='day'}><summary>{fmt(d)} · {moves.length} arrivals or departures</summary>{moves.map(e=><p key={e.status}>{e.last_day===d?'Checkout':'Arrival'} · {units.find(u=>u.id===e.resource_id)?.name} · <Link href={'/operations/stays?ref='+encodeURIComponent(e.status.slice(6))}>View stay</Link></p>)}</details>:null;
 })}
 </details><details><summary>Nightly inventory grid</summary><p className={styles.legend}><span>Booked</span><span>Blocked</span><span>Check dates</span></p><div className={styles.scroll} tabIndex={0} role="region" aria-label="Inventory by night">
 <table><thead><tr><th>Night</th>{units.map(u=><th key={u.id}>{u.name}</th>)}</tr></thead>
 <tbody>{days.map(d=><tr key={d} aria-current={d===today?'date':undefined}>
 <th scope="row"><Link href={link(d,'day')}>{fmt(d)}</Link></th>
 {units.map(u=>{const hits=[...entries,...imported].filter(e=>e.resource_id===u.id&&e.first_day<=d&&e.last_day>d);
 const stay=hits.find(e=>e.status.startsWith('Stay #'));return <td key={u.id} data-kind={hits.length>1?'review':stay?'stay':hits.length?'block':'empty'}>{hits.length>1?'Review':stay?<Link href={'/operations/stays?ref='+encodeURIComponent(stay.status.slice(6))}>{stay.first_day===d?'Arrival':'Booked'}</Link>:hits.length?(['Airbnb','Vrbo','Find A Place','Hostaway','Wedding hold'].includes(hits[0].status)?hits[0].status:'Blocked'):'—'}</td>})}
 </tr>)}</tbody></table></div>
 <p>— Unverified · Departure day is excluded. Select a date for a single night.</p>
 </details><h2>Venue events and tours</h2>
 {agenda.map((a,i)=><p key={i}><strong>{clock(new Date(a.starts_at))} · {a.name||'Busy time'}</strong> · {a.origin} · {a.note}</p>)}
 <details><summary>Calendar source entries</summary>
 {events.length?events.map((e,i)=><p key={i}>{e.label} · {clock(new Date(e.starts_at))} – {clock(new Date(e.ends_at))}</p>):<p>No recorded events or tours in this period. Verify changes in Outlook.</p>}
 </details>{user.role==='staff'?null:productionDesk()?<><h2 id="wedding">Manage wedding dates and cabin restrictions</h2><p>Review the wedding ledger first. Private date offers do not themselves reserve inventory. Use a temporary private venue hold to reserve event dates, then allocate linked cabin nights separately.</p><p><Link href="/operations/windows">Private wedding date offers</Link> · <Link href="/operations/availability">Reserve or pause cabin dates</Link></p></>:<><h2 id="wedding">Hold wedding dates</h2>
 <p>Shop House and Enclave are view only. Use up to 31 nights. Select every affected space, including any cabins needed for a wedding. A conflict rejects the entire group. Select Event venue for weddings. The departure date is excluded. Preview holds remain until released and are never exported.</p>
 <form action={changeBlock}><label>Wedding name <input name="party" maxLength={90} required={user.role!=='owner'} placeholder="Couple or event"/></label>
 <div className={styles.bar}><label>Arrival <input name="arrival" type="date" defaultValue={day} required/></label><label>Departure <input name="departure" type="date" defaultValue={step(day,1)} required/></label></div>
 <fieldset><legend>Include these spaces</legend>{units.filter(u=>!['shop-house','enclave'].includes(u.id)).map(u=><label key={u.id}><input type="checkbox" name="resource" value={u.id} disabled={u.active}/> {u.name}</label>)}</fieldset>
 <button>Save preview hold</button></form>
 {batches.map(b=>{const rows=entries.filter(e=>e.batch===b);return <form className={styles.bar} key={b} action={changeBlock}>
 <input type="hidden" name="day" value={day}/><input type="hidden" name="release" value={b}/>
 <span>{rows[0].party||'Preview hold'} · {rows[0].first_day} to {rows[0].last_day} · {rows.map(e=>units.find(u=>u.id===e.resource_id)?.name).join(', ')}</span><button>Release group</button></form>})}
 </>}{user.role==='owner'&&<details><summary>Historical package dates · {archive.length} in view</summary>
 <p>Published {publishedCalendar.capturedOn}. These are archived offers. They never block inventory or set rates.</p>
 {archive.map((w,i)=><p key={i}>{w.start} – {w.end} · Website ${w.priceCents/100}{w.otherVenueXDayTagCents?.length?' · Check VenueX day tags $'+w.otherVenueXDayTagCents.map(n=>n/100).join(', $'):''}</p>)}</details>}
 </section>;
}

