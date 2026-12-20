import {upcomingPublishedWindows} from '@/lib/venue/published-calendar';
import {database,inventoryLock} from '@/lib/venue/db';
import {currentStaff} from '@/lib/venue/access';
import {redirect} from 'next/navigation';
import {validDay} from '@/lib/pms/calendar.mjs';
export const dynamic='force-dynamic';
export const metadata={title:'Wedding date offers',robots:{index:false}};
async function access(){
 const s=await currentStaff();
 if(!s||s.role==='staff'||s.email==='bootstrap'||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration'||process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE!=='false'||process.env.NEXT_PUBLIC_SITE_LIVE!=='false')redirect('/operations');
 return s;
}
async function save(form:FormData){
 'use server';
 const user=await access(),field=(k:string)=>String(form.get(k)||'').trim();
 const a=field('start'),b=field('end'),name=field('label'),price=field('price'),ids=Array.from(new Set(form.getAll('space').map(String))).sort();
 const valid=(v:string)=>validDay(v.slice(0,10))&&/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
 let result='invalid';
 try{
 result=await database().begin(async tx=>{
 await inventoryLock(tx);
 if(!valid(a)||!valid(b)||b<=a||!name||name.length>80||!ids.length||!ids.includes('ceremony')||!/^\d{1,6}(\.\d{1,2})?$/.test(price)||Number(price)<=0||field('verified')!=='yes')return 'invalid';
 const choices=await tx`select id from venue_resources where id in ${tx(ids)} and id<>'tour'`;
 if(choices.length!==ids.length)return 'invalid';
 const [slot]=await tx`select ${a}::timestamp at time zone 'America/Chicago' as first,${b}::timestamp at time zone 'America/Chicago' as last`;
 if(slot.first<=new Date()||slot.last<=slot.first)return 'invalid';
 const [match]=await tx`select 1 from venue_event_windows where starts_at<${slot.last} and ends_at>${slot.first} and (state<>'held' or expires_at>now()) limit 1`;
 if(match)return 'overlap';
 const [row]=await tx`insert into venue_event_windows(label,starts_at,ends_at,price_cents,resources,state,public_listing) values(${name},${slot.first},${slot.last},${Math.round(Number(price)*100)},${ids}::text[],'open',false) returning id`;
 await tx`insert into venue_staff_audit(actor,action) values(${user.email},'Private date offer '||${row.id}::text)`;
 return 'saved';
 });
 }catch{result='error'}
 redirect('/operations/windows?result='+result)
}
export default async function Windows({searchParams}:{searchParams:Promise<{result?:string;rate?:string}>}){
 await access();
 const {result,rate}=await searchParams,sql=database();
 const dates=upcomingPublishedWindows(),selected=dates.find(d=>d.start+'/'+d.end===rate);
 const spaces=await sql`select id,label from venue_resources where id<>'tour' order by label`;
 return <section><h1>Wedding date offers</h1><a href="/operations?tab=events#events">Review date windows</a> · <a href="/event-availability">Guest view</a>
 <p>Private pricing worksheet. Save one exact package window at a time. Use the agreed season and weekday rate for those dates. Saving does not publish availability, reserve space or charge anyone.</p>
 {result&&<p role="status">{result==='saved'?'Private window saved. Confirm inventory before publishing.':result==='overlap'?'An event window overlaps these dates. Review existing windows.':result==='invalid'?'Choose future dates, include the ceremony space and verify the package amount.':'Could not save this window. Review the event list before retrying.'}</p>}
 <details><summary>Package terms and invoice examples</summary>
 <p>Outlook · May 21, 2026. Full weekend $9,900 · Monday–Thursday $6,900 · weekday ceremony hall from $1,500 · Thursday or Sunday from $3,900 · Saturday from $6,900 depending on month.</p>
 <p>25% deposit, another 25% within 90 days, balance due 60 days before the wedding. Check the signed agreement for exceptions and short lead times.</p>
 <p>QuickBooks examples · Full Weekend #1834 $7,900 · Top of the Hill 1 #1839 $3,600 · Single Day #1825 $3,100. Confirm lodging and extras separately. Contract pricing takes precedence.</p></details>
 <form action="/operations/windows"><label>Published date prices · November 30 snapshot<select name="rate" defaultValue={rate||''}><option value="">Enter manually</option>{dates.map(d=><option key={d.start+'/'+d.end} value={d.start+'/'+d.end}>{d.start} – {d.end} · ${d.priceCents/100}{'otherVenueXDayTagCents' in d?' · check daily rate':''}</option>)}</select></label> <button>Load dates and price</button></form>
 {selected&&<p>Verify noon arrival, 10 am departure and current availability. {selected.otherVenueXDayTagCents?.length?'VenueX day rates · '+selected.otherVenueXDayTagCents.map(c=>'$'+c/100).join(', ')+'. Verify the package total.':''}</p>}
 <form key={rate||'manual'} action={save}><div className="filters"><label>Package name<input required name="label" maxLength={80}/></label><label>Start · Central<input required type="datetime-local" name="start" defaultValue={selected?selected.start+"T12:00":""}/></label><label>End · Central<input required type="datetime-local" name="end" defaultValue={selected?selected.end+"T10:00":""}/></label><label>Agreed price (USD)<input type="number" min="0.01" max="999999.99" step="0.01" name="price" defaultValue={selected?selected.priceCents/100:""} required/></label></div>
 <fieldset><legend>Package spaces</legend><div className="filters">{spaces.map(s=><label key={s.id}><input type="checkbox" name="space" value={s.id} defaultChecked={s.id==='ceremony'}/>{s.label}</label>)}</div></fieldset>
 <p><label><input type="checkbox" name="verified" value="yes" required/> I checked the dates and price against the lodge’s package terms.</label></p>
 <button>Save private offer</button></form></section>
}
+Number(selected.otherVenueXDayTagCents)/100+'. Verify the package total.':''}</p>}
 <form key={rate||'manual'} action={save}><div className="filters"><label>Package name<input required name="label" maxLength={80}/></label><label>Start · Central<input required type="datetime-local" name="start"/></label><label>End · Central<input required type="datetime-local" name="end"/></label><label>Agreed price (USD)<input type="number" min="0.01" max="999999.99" step="0.01" name="price" required/></label></div>
 <fieldset><legend>Package spaces</legend><div className="filters">{spaces.map(s=><label key={s.id}><input type="checkbox" name="space" value={s.id} defaultChecked={s.id==='ceremony'}/>{s.label}</label>)}</div></fieldset>
 <p><label><input type="checkbox" name="verified" value="yes" required/> I checked the dates and price against the lodge’s package terms.</label></p>
 <button>Save private offer</button></form></section>
}


