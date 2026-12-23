import {upcomingPublishedWindows} from '@/lib/venue/published-calendar';
import {database,inventoryLock} from '@/lib/venue/db';
import {currentStaff,productionDesk} from '@/lib/venue/access';
import {redirect} from 'next/navigation';
import {validDay,pinnedCalendarReadAllowed} from '@/lib/pms/calendar.mjs';
export const dynamic='force-dynamic';
export const metadata={title:'Wedding date offers',robots:{index:false}};
async function access(){
 const s=await currentStaff();
 const preview=process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration'&&process.env.NEXT_PUBLIC_SITE_LIVE==='false'&&process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false';
 if(!s||s.role==='staff'||s.email==='bootstrap'||!(preview||(productionDesk()&&pinnedCalendarReadAllowed())))redirect('/operations');
 return s;
}
async function save(form:FormData){
 'use server';
 const user=await access(),field=(k:string)=>String(form.get(k)||'').trim();
 const a=field('start'),b=field('end'),name=field('label'),price=field('price'),ids=Array.from(new Set(form.getAll('space').map(String))).sort();
 const hours=Number(field('holdHours')||0),release=field('release');
 const valid=(v:string)=>validDay(v.slice(0,10))&&/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
 let result='invalid';
 try{
 result=await database().begin(async tx=>{
 await inventoryLock(tx);
 if(release){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(release))return 'invalid';
  const [held]=await tx`select id from venue_event_windows w where w.id=${release}::uuid and w.state='held' and not w.public_listing and w.expires_at>now() and (${user.role==='owner'} or exists(select 1 from venue_staff_audit a where a.actor=${user.email} and a.action='Private venue hold '||w.id::text)) for update`;
  if(!held)return 'invalid';
  const [linked]=await tx`select 1 from pms_private.desk_closed where wedding=${release}::uuid limit 1`;
  if(linked)return 'release_cabins';
  await tx`update venue_event_windows set state='open',expires_at=null,updated_at=now() where id=${release}::uuid`;
  await tx`insert into venue_staff_audit(actor,action) values(${user.email},'Private venue hold released '||${release})`;
  return 'released';
 }
 if(![0,24,48].includes(hours)||(hours>0&&(field('holdVerified')!=='yes'||ids.some(id=>!['ceremony','reception','deck','bridal'].includes(id)))))return 'invalid';
 if(!valid(a)||!valid(b)||b<=a||!name||name.length>80||!ids.length||!ids.includes('ceremony')||!/^\d{1,6}(\.\d{1,2})?$/.test(price)||Number(price)<=0||field('verified')!=='yes')return 'invalid';
 const choices=await tx`select id from venue_resources where id in ${tx(ids)} and id<>'tour'`;
 if(choices.length!==ids.length)return 'invalid';
 const [slot]=await tx`select ${a}::timestamp at time zone 'America/Chicago' as first,${b}::timestamp at time zone 'America/Chicago' as last`;
 if(slot.first<=new Date()||slot.last<=slot.first)return 'invalid';
 const [match]=await tx`select 1 from venue_event_windows where starts_at<${slot.last} and ends_at>${slot.first} and (state in ('booked','closed') or (state='held' and expires_at>now()) or (${hours}::int=0 and state='open')) limit 1`;
 if(match)return 'overlap';
 if(hours){
  const [busy]=await tx`select (
   exists(select 1 from pms_private.lodge_agenda a where a.starts_at<${slot.last} and a.ends_at>${slot.first})
   or exists(select 1 from pms_private.allocation a where a.resource_id='event-venue' and a.state in ('held','confirmed','maintenance','external') and a.occupied_window && tstzrange(${slot.first},${slot.last},'[)'))
   or exists(select 1 from pms_private.rehearsal_block a where a.resource_id='event-venue' and a.released_at is null and (a.arrival::timestamp at time zone 'America/Chicago')<${slot.last} and (a.departure::timestamp at time zone 'America/Chicago')>${slot.first})
  ) as conflict`;
  if(busy.conflict)return 'overlap';
 }
 const [row]=await tx`insert into venue_event_windows(label,starts_at,ends_at,price_cents,resources,state,public_listing,expires_at) values(${name},${slot.first},${slot.last},${Math.round(Number(price)*100)},${ids}::text[],${hours?'held':'open'},false,case when ${hours}::int>0 then now()+make_interval(hours=>${hours}::int) end) returning id`;
 await tx`insert into venue_staff_audit(actor,action) values(${user.email},${hours?'Private venue hold ':'Private date offer '}||${row.id}::text)`;
 return hours?'held':'saved';
 });
 }catch{result='error'}
 redirect('/operations/windows?result='+result)
}
export default async function Windows({searchParams}:{searchParams:Promise<{result?:string;rate?:string}>}){
 const user=await access();
 const {result,rate}=await searchParams,sql=database();
 const dates=upcomingPublishedWindows(),selected=dates.find(d=>d.start+'/'+d.end===rate);
 const spaces=await sql`select id,label from venue_resources where id<>'tour' order by label`;
 const holds=await sql`select w.id,w.label,to_char(w.starts_at at time zone 'America/Chicago','Mon DD, YYYY HH24:MI') starts,to_char(w.expires_at at time zone 'America/Chicago','Mon DD, YYYY HH24:MI') expiry,(${user.role==='owner'} or exists(select 1 from venue_staff_audit a where a.actor=${user.email} and a.action='Private venue hold '||w.id::text)) can_release from venue_event_windows w where w.state='held' and not w.public_listing and w.expires_at>now() order by w.starts_at`;
 return <section><h1>Wedding date offers and holds</h1><a href="/operations?tab=events#events">Review date windows</a> · <a href="/event-availability">Guest view</a> · <a href="/operations/availability">Allocate cabin nights</a>
 <p>Private pricing worksheet and temporary venue holds. A private offer does not reserve any space. A temporary venue hold protects the selected event dates inside the PMS only, and expires automatically. Neither option publishes availability, sends a message or charges anyone.</p>
 {result&&<p role="status">{result==='released'?'Private venue hold released. The private price worksheet remains.':result==='release_cabins'?'Release linked cabin restrictions first, then release the venue hold.':result==='held'?'Private venue hold saved. Allocate the lodging nights separately using the linked hold.':result==='saved'?'Private window saved. Confirm inventory before publishing.':result==='overlap'?'An event window overlaps these dates. Review existing windows.':result==='invalid'?'Verify the dates, price and venue spaces. For a temporary hold, check the live Outlook calendar and choose only venue spaces; allocate lodging separately.':'Could not save this window. Review the event list before retrying.'}</p>}
 {holds.length>0&&<section><h2>Active private venue holds</h2>{holds.map(h=><div key={h.id}><strong>{h.label}</strong> · {h.starts} CT · expires {h.expiry} CT {h.can_release&&<form action={save}><input type="hidden" name="release" value={h.id}/><button>Release venue hold</button></form>}</div>)}</section>}
 <details><summary>Package terms and invoice examples</summary>
 <p>Outlook · May 21, 2026. Full weekend $9,900 · Monday–Thursday $6,900 · weekday ceremony hall from $1,500 · Thursday or Sunday from $3,900 · Saturday from $6,900 depending on month.</p>
 <p>25% deposit, another 25% within 90 days, balance due 60 days before the wedding. Check the signed agreement for exceptions and short lead times.</p>
 <p>QuickBooks examples · Full Weekend #1834 $7,900 · Top of the Hill 1 #1839 $3,600 · Single Day #1825 $3,100. Confirm lodging and extras separately. Contract pricing takes precedence.</p></details>
 <form action="/operations/windows"><label>Published date prices · November 30 snapshot<select name="rate" defaultValue={rate||''}><option value="">Enter manually</option>{dates.map(d=><option key={d.start+'/'+d.end} value={d.start+'/'+d.end}>{d.start} – {d.end} · ${d.priceCents/100}{'otherVenueXDayTagCents' in d?' · check daily rate':''}</option>)}</select></label> <button>Load dates and price</button></form>
 {selected&&<p>Verify noon arrival, 10 am departure and current availability. {selected.otherVenueXDayTagCents?.length?'VenueX day rates · '+selected.otherVenueXDayTagCents.map(c=>'$'+c/100).join(', ')+'. Verify the package total.':''}</p>}
 <form key={rate||'manual'} action={save}><div className="filters"><label>Package name<input required name="label" maxLength={80}/></label><label>Start · Central<input required type="datetime-local" name="start" defaultValue={selected?selected.start+"T12:00":""}/></label><label>End · Central<input required type="datetime-local" name="end" defaultValue={selected?selected.end+"T10:00":""}/></label><label>Agreed price (USD)<input type="number" min="0.01" max="999999.99" step="0.01" name="price" defaultValue={selected?selected.priceCents/100:""} required/></label></div>
 <fieldset><legend>Package spaces</legend><div className="filters">{spaces.map(s=><label key={s.id}><input type="checkbox" name="space" value={s.id} defaultChecked={s.id==='ceremony'}/>{s.label}</label>)}</div></fieldset>
 <p><label><input type="checkbox" name="verified" value="yes" required/> I checked the dates and price against the lodge’s package terms.</label></p>
 <label>Action<select name="holdHours" defaultValue="0"><option value="0">Save private offer only</option><option value="24">Hold venue for 24 hours</option><option value="48">Hold venue for 48 hours</option></select></label>
 <p><label><input type="checkbox" name="holdVerified" value="yes"/> For a venue hold, I checked Outlook and the wedding ledger and confirmed these dates can be held. Select only the ceremony, reception, deck or bridal suite; reserve linked lodging nights separately.</label></p>
 <button>Save private offer or hold</button></form></section>
}
