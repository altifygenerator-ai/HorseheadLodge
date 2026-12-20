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
export default async function Windows({searchParams}:{searchParams:Promise<{result?:string}>}){
 await access();
 const {result}=await searchParams,sql=database();
 const spaces=await sql`select id,label from venue_resources where id<>'tour' order by label`;
 return <section><h1>Wedding date offers</h1><a href="/operations?tab=events#events">Review date windows</a> · <a href="/event-availability">Guest view</a>
 <p>Private pricing worksheet. Save one exact package window at a time. Use the agreed season and weekday rate for those dates. Saving does not publish availability, reserve space or charge anyone.</p>
 {result&&<p role="status">{result==='saved'?'Private window saved. Confirm inventory before publishing.':result==='overlap'?'An event window overlaps these dates. Review existing windows.':result==='invalid'?'Choose future dates, include the ceremony space and verify the package amount.':'Could not save this window. Review the event list before retrying.'}</p>}
 <form action={save}><div className="filters"><label>Package name<input required name="label" maxLength={80}/></label><label>Start · Central<input required type="datetime-local" name="start"/></label><label>End · Central<input required type="datetime-local" name="end"/></label><label>Agreed price (USD)<input type="number" min="0.01" max="999999.99" step="0.01" name="price" required/></label></div>
 <fieldset><legend>Package spaces</legend><div className="filters">{spaces.map(s=><label key={s.id}><input type="checkbox" name="space" value={s.id} defaultChecked={s.id==='ceremony'}/>{s.label}</label>)}</div></fieldset>
 <p><label><input type="checkbox" name="verified" value="yes" required/> I checked the dates and price against the lodge’s package terms.</label></p>
 <button>Save private offer</button></form></section>
}
