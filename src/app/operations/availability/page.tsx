import {currentStaff,productionDesk} from '@/lib/venue/access';
import {database,inventoryLock} from '@/lib/venue/db';
import {redirect} from 'next/navigation';
import {randomUUID} from 'node:crypto';
import {validDay,pinnedCalendarReadAllowed} from '@/lib/pms/calendar.mjs';
export const dynamic='force-dynamic';
export const metadata={title:'Lodging availability',robots:{index:false}};
const reasons=['Wedding package','Complimentary stay','Private event','Owner use','Maintenance','Property closure','Other'];
async function guard(){
 const s=await currentStaff();
 const preview=process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration'&&process.env.NEXT_PUBLIC_SITE_LIVE==='false'&&process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false';
 if(!s||s.role==='staff'||s.email==='bootstrap'||!(preview||(productionDesk()&&pinnedCalendarReadAllowed())))redirect('/operations');
 return s;
}
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date());
async function save(f:FormData){
 'use server';
 const s=await guard(),v=(k:string)=>String(f.get(k)||'').trim(),release=v('release'),pause=v('mode')==='pause',start=pause?today():v('start'),end=v('end'),reason=v('reason'),detail=v('detail'),wedding=v('wedding'),hours=Number(v('hours'));
 let result='invalid';
 try{
 result=await database().begin(async tx=>{
 await inventoryLock(tx);
 if(release){
 const changed=await tx`update pms_private.desk_closure set released_at=now(),released_by=${s.email} where id=${release}::uuid and released_at is null and (actor=${s.email} or ${s.role==='owner'}) returning id`;
 return changed.length?'released':'invalid'
 }
 if(!reasons.includes(reason)||!detail||detail.length>120||!validDay(start)||start<today()||(!pause&&(!validDay(end)||end<=start))||![0,2,24,48].includes(hours)||(pause&&(hours||wedding||reason==='Wedding package'))||(!wedding&&reason==='Wedding package'))return 'invalid';
 const units=await tx`select id from pms_private.resource where id<>'event-venue' and not active order by id for update`;
 const ids=f.get('all')?units.map(u=>String(u.id)):Array.from(new Set(f.getAll('unit').map(String)));
 if(!ids.length||ids.some(id=>!units.some(u=>u.id===id))||(f.get('all')&&units.length!==8))return 'invalid';
 const batch=randomUUID();
 const event=wedding?(await tx`select state,expires_at from venue_event_windows where id=${wedding}::uuid and (state='booked' or (state='held' and expires_at>now())) for update`)[0]:null;
 if(wedding&&!event)return 'invalid';
 const deadline=event?.state==='held'?event.expires_at:null;
 for(const id of ids)await tx`insert into pms_private.desk_closure(batch,resource_id,actor,reason,detail,arrival,departure,wedding,expires_at) values(${batch},${id},${s.email},${reason},${detail},${start}::date,${pause?null:end}::date,${wedding||null}::uuid,least(${deadline}::timestamptz,case when ${hours}::int>0 then now()+make_interval(hours=>${hours}::int) end))`;
 return 'saved';
 });
 }catch(e){result=['23505','23P01'].includes(String((e as {code?:string}).code))?'conflict':'error'}
 redirect('/operations/availability?result='+result)
}
export default async function Availability({searchParams}:{searchParams:Promise<{result?:string}>}){
 const s=await guard(),sql=database(),{result}=await searchParams;
 const units=await sql`select id,name,active from pms_private.resource where id<>'event-venue' order by name`;
 const rows=await sql`select c.id,c.resource_id,c.reason,c.detail,c.actor,c.arrival::text a,c.departure::text b,to_char(c.expires_at at time zone 'America/Chicago','Mon DD HH24:MI') expiry,w.label from pms_private.desk_closed c left join venue_event_windows w on c.wedding=w.id where c.departure is null or c.departure>${today()}::date order by c.arrival`;
 const weddings=await sql`select id,label,starts_at from venue_event_windows where ends_at>now() and (state='booked' or (state='held' and expires_at>now())) order by starts_at`;
 const notices:Record<string,string>={saved:'Saved locally. Confirm restrictions in each sales channel.',released:'Local restriction released. Other blocks still apply.',invalid:'Check the selection, dates, reason and event. A pause cannot expire or be attached to a wedding.',conflict:'A stay, block or prior pause conflicts. Nothing was added.',error:'Save failed. Check the calendar before retrying.'};
 return <section><h1>Lodging availability</h1>
 <p role="alert">Local PMS restrictions protect these dates. Existing bookings stay in place. Verify Airbnb, Vrbo and other external listings separately until direct connections are configured. A calendar feed cannot guarantee an indefinite pause.</p>
 {result&&Object.hasOwn(notices,result)&&<p role="status">{notices[result]}</p>}
 <a href="/operations/calendar">Review calendar</a> · <a href="/operations/stays">Reservations</a>
 <div className="ledger"><table><thead><tr><th>Accommodation</th><th>Local restrictions</th><th>External status</th></tr></thead><tbody>
 {units.map(u=>{const blocks=rows.filter(r=>r.resource_id===u.id);return <tr key={u.id}><td>{u.name}</td><td>{!blocks.length&&'No extra restrictions'}{blocks.map(r=><div key={r.id}><strong>{r.b?r.a+' to '+r.b:'Paused until reopened'}</strong> · {r.reason} · {r.detail} {r.label} {r.expiry&&' · Expires '+r.expiry+' CT'}
 {(r.actor===s.email||s.role==='owner')&&<form action={save}><input type="hidden" name="release" value={r.id}/><button type="submit">Release restriction</button></form>}</div>)}</td><td>Verify manually</td></tr>})}
 </tbody></table></div>
 <h2>Pause rentals or reserve nights</h2>
 <form action={save}><fieldset><legend>Accommodations</legend>
 <label><input type="checkbox" name="all"/> All eight accommodations (overrides selection)</label>
 <div className="filters">{units.map(u=><label key={u.id}><input type="checkbox" name="unit" value={u.id} disabled={u.active}/>{u.name}</label>)}</div></fieldset>
 <div className="filters"><label>Restriction<select name="mode"><option value="dates">Specific nights</option><option value="pause">Pause from today</option></select></label>
 <label>Reason<select name="reason" required defaultValue=""><option value="" disabled>Select reason</option>{reasons.map(x=><option key={x}>{x}</option>)}</select></label>
 <label>Event or reason details<input name="detail" maxLength={120} required/></label>
 <label>Wedding<select name="wedding"><option value="">No linked event</option>{weddings.map(w=><option key={w.id} value={w.id}>{w.label} · {new Date(w.starts_at).toLocaleDateString('en-US',{timeZone:'America/Chicago'})}</option>)}</select></label></div>
 <p>Wedding packages require a held or booked event. Linked cabin holds expire no later than a temporary venue hold. Choose the accommodation nights independently. Departure is excluded. Pauses ignore dates. No charges or invoices are created.</p>
 <div className="filters"><label>Arrival<input type="date" name="start" min={today()}/></label><label>Departure<input type="date" name="end" min={today()}/></label>
 <label>Temporary hold<select name="hours"><option value="0">No early expiry</option>{[2,24,48].map(h=><option key={h} value={h}>{h} hours</option>)}</select></label><button type="submit">Save local restriction</button></div></form></section>
}
