import {renderLodgeMail} from '@/lib/venue/lodge-mail';
import {database} from '@/lib/venue/db';
import {previewShadowAllowed} from '@/lib/venue/outlook-shadow';

const time=(d:Date)=>new Date(d).toLocaleString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
export default async function ReviewPanel({search}:{search:string}){
 if(!previewShadowAllowed())return null;
 const sql=database();
 try{
 const [runs,mail,windows,checks,tours,receipts]=await Promise.all([
 sql`select * from pms_private.outlook_run order by started_at desc limit 8`,
 sql`select folder,source,received_at,subject,decision,thread_checked,thread_stop,case when thread_checked>now()-interval '25 minutes' and thread_stop is null and not exists(select 1 from pms_private.outlook_capture b where b.thread_id=a.thread_id and b.external_id<>a.external_id) then draft end draft from pms_private.outlook_capture a where ${search}='' or position(lower(${search}::text) in lower(concat_ws(' ',a.subject,a.folder,a.source,a.reply_address,a.decision)))>0 order by received_at desc limit 50`,
 sql`select starts_at,ends_at,state,exists(
   select 1 from pms_private.outlook_window other where other.state='busy' and other.external_id<>w.external_id
   and other.starts_at<w.ends_at and other.ends_at>w.starts_at
 ) as overlaps_event from pms_private.outlook_window w where ends_at>now() order by state='busy',starts_at limit 1000`,
 sql`select data->>'label' label,data->>'status' status,data->>'delivery' delivery,data->>'match' batch,failure is not null failed,checked_at from pms_private.finance_check order by checked_at desc`,
 sql`select t.starts_at,count(w.external_id)::int candidates,count(w.external_id) filter(where w.tour_key=t.legacy_key)::int matches
 from venue_legacy_tours t left join pms_private.outlook_window w on w.starts_at=t.starts_at and w.ends_at=t.ends_at and w.state='busy'
 where t.ends_at>now() and t.starts_at<now()+interval '365 days' group by t.legacy_key,t.starts_at order by t.starts_at`,
 sql`select i.provider,coalesce(r.outcome,'missing review') outcome,count(*)::int n
 from pms_private.webhook_inbox i left join pms_private.shadow_payment_review r using(provider,account_id,event_id)
 group by 1,2 order by 1,2`]);
 const recent=runs.find(r=>r.origin==='scheduler'&&r.outcome==='checked');
 const stale=!recent||Date.now()-Number(new Date(recent.finished_at))>25*60000;
 return <section id="owner-review" style={{background:'#f5f3eb',padding:'clamp(14px,3vw,32px)',borderTop:'4px solid #344f43',marginBlock:24,overflowWrap:'anywhere'}}>
 <p className="section-label">Owner review · Central time</p>
 <h2>Mail, dates & payments</h2><a className="button button-dark" href="/operations/stays">Review Hostaway stays</a>
 <p><strong>{stale?'Scheduled check overdue or unverified':'Recent scheduler check'}</strong> · <a href="/operations/integrations/outlook">Check Outlook</a></p>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,275px),1fr))',gap:20}}>
 <div><h3>Inquiry review</h3><p>Latest 50 · No delivery or follow-ups</p>
 <form action="/operations#owner-review" method="get"><label>Search mail and history<input type="search" name="q" maxLength={120} defaultValue={search} style={{width:'100%',boxSizing:'border-box'}}/></label><button>Search</button> {search&&<a href="/operations#owner-review">Clear</a>}</form>
 {!mail.length&&<p>No new messages captured.</p>}
 {mail.map((m,i)=><details key={i}><summary>{time(m.received_at)} · {m.folder} · {m.thread_stop||m.decision}</summary><p>{m.source} · {m.subject}</p><p>{m.thread_checked?'Thread checked '+time(m.thread_checked):'Thread not checked'}</p><p>{m.draft?renderLodgeMail('inquiry',m.draft).text:'Review the original message in Outlook.'}</p></details>)}</div>
 <div><h3>Outlook calendar</h3><p>Next 365 days · Verify dates before booking</p>
 <details><summary>Upcoming VenueX tours ({tours.length})</summary>
 {tours.map((t,i)=><p key={i}>{time(t.starts_at)} · {t.matches===1?'Name and time match':t.matches>1?'Multiple matches':'Verify in Outlook'} · {t.candidates} at this time</p>)}</details>
 {!windows.length&&<p>No busy times on file.</p>}
 {windows.filter(w=>w.state!=='busy').map((w,i)=><p key={i}>Review {w.state} event · {time(w.starts_at)} – {time(w.ends_at)}</p>)}
 {windows.some(w=>w.state==='busy'&&w.overlaps_event)&&<p>Overlapping entries found. Check the spaces involved in Outlook.</p>}
 <details><summary>Busy times ({windows.filter(w=>w.state==='busy').length})</summary>{windows.filter(w=>w.state==='busy').map((w,i)=><p key={i}>{w.overlaps_event?'Overlap · ':''}{time(w.starts_at)} – {time(w.ends_at)}</p>)}</details></div>
 <div><h3>Sandbox accounting</h3>
 <details><summary>Signed notifications ({receipts.reduce((n,r)=>n+r.n,0)})</summary>
 <p>These checks do not confirm a reservation or post to the ledger.</p>
 {receipts.map((r,i)=><p key={i}>{r.provider} · {r.n} {r.outcome==='not_linked'?'without a PMS payment reference':r.outcome}</p>)}</details>
 {checks.filter(c=>c.failed||/review/i.test(c.status+' '+c.delivery)).map((c,i)=><p key={i}><strong>{c.label}</strong><br/>{c.failed?'Scan failed':c.status}<br/>{c.delivery}</p>)}
 <details><summary>All checks ({checks.length})</summary>{checks.map((c,i)=><p key={i}>{c.checked_at&&time(c.checked_at)} · {c.label} · {c.status} {c.batch} {c.delivery}</p>)}</details></div>
 </div>
 <details><summary>Recent Outlook checks</summary>{runs.map(r=><p key={r.id}>{time(r.started_at)} · {r.origin} · {r.outcome} {r.imported!=null&&<>· {r.imported} new messages · {r.busy==null?'calendar unverified':r.busy+' busy times'}</>}</p>)}</details>
 </section>;
 }catch{return <p>Owner review unavailable. Check integration diagnostics before using these dates.</p>}
}