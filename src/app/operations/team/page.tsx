import {productionDesk} from '@/lib/venue/access';
import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {previewShadowAllowed} from '@/lib/venue/outlook-shadow';
import {revalidatePath} from 'next/cache';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Team desk',robots:{index:false,follow:false}};
async function access(){
 const s=await currentStaff();
 if(!s||s.email==='bootstrap'||(!productionDesk()&&(!previewShadowAllowed()||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')))redirect('/operations');
 return s;
}
async function save(data:FormData){
 'use server';
 const s=await access(),sql=database(),v=(k:string)=>String(data.get(k)||'').trim();
 const result=v('id')?await sql`
 with changed as (update pms_private.team_jobs set state=case when state='Open' then 'Started' else 'Done' end
 where id=${v('id')}::uuid and state=${v('state')} and state!='Done' and (assignee=${s.email} or ${s.role}='owner') returning id,state)
 insert into public.venue_staff_audit(actor,action) select ${s.email},concat('Team task ',id,' ',state) from changed returning id`
 :s.role==='owner'?await sql`
 with added as (insert into pms_private.team_jobs(kind,unit,detail,due,assignee)
 select ${v('kind')},u.name,${v('detail')},${v('due')}::date,a.email from pms_private.desk_units u cross join public.venue_staff_users a
 where u.name=${v('unit')} and a.enabled and a.email=${v('email')} on conflict do nothing returning id)
 insert into public.venue_staff_audit(actor,action) select ${s.email},concat('Team task created ',id) from added returning id`:[];
 revalidatePath('/operations/team');
 redirect('/operations/team?result='+(result.length?'saved':'unchanged'));
}
export default async function Team({searchParams}:{searchParams:Promise<{q?:string,key?:string,result?:string}>}){
 const s=await access(),owner=s.role==='owner',sql=database(),p=await searchParams,q=String(p.q||'').trim().slice(0,80);
 const tasks=await sql`select *,due::text as day from pms_private.team_jobs where assignee=${s.email} or ${owner} order by state='Done',due,id`;
 const users=owner?await sql`select email,name from public.venue_staff_users where enabled order by name`:[];
 const units=owner?await sql`select name from pms_private.desk_units order by name`:[];
 const leads=owner?await sql`select * from pms_private.team_contacts where strpos(lower(concat_ws(' ',name,email,phone_raw)),lower(${q}))>0 order by inquiry_date desc nulls last,legacy_key limit 30`:[];
 const history=owner&&p.key?await sql`select * from pms_private.team_history where legacy_key=${String(p.key)} order by day desc nulls last`:[];
 const admin=owner||s.role==='manager';
 const recent=admin?await sql`select name,stage_raw,source_raw,inquiry_date::text as day,event_date_unverified::text requested from public.venue_legacy_leads where event_type_raw ilike 'Wedding%' and inquiry_date>=(now() at time zone 'America/Chicago')::date-7 order by inquiry_date desc,imported_at desc limit 50`:[];
 const weddings=admin?await sql`select subject,decision,to_char(received_at at time zone 'America/Chicago','YYYY-MM-DD HH24:MI') as stamp from pms_private.team_weddings order by received_at desc limit 20`:[];
 return <section className="content-width venue-tool" style={{paddingBlock:48,overflowWrap:'anywhere'}}>
 <a href="/operations">← Operations</a><h1>Team desk</h1><p>Staging only · No notifications sent</p>
 {admin&&<><h2 id="weddings">Wedding inquiries</h2>
 <details open><summary>Recent VenueX inquiries ({recent.length})</summary>
 <p>Imported records only. Requested dates do not reserve the venue.</p>
 {recent.map((r,i)=><p key={i}><mark>{r.day}</mark> <strong>{r.name}</strong> · {r.source_raw} · {r.stage_raw} {r.requested&&' · Requested '+r.requested}</p>)}</details>
 <h3>Possible wedding messages in Outlook</h3><p>Check the inbox for newer inquiries. These lists can overlap.</p>
 {weddings.map((w,i)=><p key={i}><mark>{w.stamp} CT</mark> {w.subject} · {w.decision}</p>)}
 <a href="/operations/stays">Stays &amp; invoices</a> · <a href="/operations/calendar">Turnover calendar</a></>}
 {owner&&<><h2 id="contacts">Contact history</h2><p><a href="/operations/contacts">CRM source reconciliation</a></p><form><input aria-label="Search contacts" name="q" defaultValue={q} placeholder="Name, email or phone"/> <button>Search</button></form>
 <p>Up to 30 results. Message and invoice matches are provisional. Verify linked stays before acting.</p>
 {leads.map(l=><div key={l.legacy_key} style={{paddingBlock:8,borderBottom:'1px solid #ddd'}}>
 <a href={'?q='+encodeURIComponent(q)+'&key='+encodeURIComponent(l.legacy_key)+'#profile'}>{l.name||l.email||'Unnamed contact'}</a> · {l.stage_raw} · {l.inquiry_date}
 {l.legacy_key===p.key&&<div id="profile"><p><a href={'/operations?tab=history&q='+encodeURIComponent(l.email||l.name||'')}>Find mail</a> · <a href={'/operations/stays?ref='+encodeURIComponent(l.name||'')}>Check stays</a> · <a href={'/operations?tab=invoices&filter=all&q='+encodeURIComponent(l.name||'')}>Find invoices</a></p><strong>{l.email} · {l.phone_raw}</strong>{history.length?history.map((r,i)=><p key={i}>{r.day} · {r.detail}</p>):<p>No matching history</p>}</div>}</div>)}</>}
 <h2 id="tasks">Housekeeping &amp; maintenance</h2>
 {p.result&&<p role="status">{p.result==='saved'?'Saved':'No change. Check for a duplicate or an updated task.'}</p>}
 {owner&&<form action={save} style={{display:'grid',gap:12,maxWidth:520}}>
 <label>Work <select name="kind"><option>Housekeeping</option><option>Maintenance</option></select></label>
 <label>Property <select name="unit">{units.map(u=><option key={u.name}>{u.name}</option>)}</select></label>
 <label>Assigned to <select name="email">{users.map(u=><option key={u.email} value={u.email}>{u.name||u.email}</option>)}</select></label>
 <label>Due <input type="date" required name="due"/></label>
 <input name="detail" required maxLength={200} aria-label="Work description" placeholder="Task details without guest information"/>
 <button>Add task</button></form>}
 {!tasks.length&&<p>No tasks assigned</p>}
 {tasks.map(t=><form action={save} key={t.id}><p>{t.day} · {t.unit} · {t.kind} · {t.assignee} · {t.state}</p><strong>{t.detail}</strong>
 <input type="hidden" name="id" value={t.id}/><input type="hidden" name="state" value={t.state}/>
 {t.state!=='Done'&&<button>{t.state==='Open'?'Start':'Complete'}</button>}</form>)}
 </section>
}
