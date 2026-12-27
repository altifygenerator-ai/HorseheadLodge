import {coexistenceRequested,isolatedProductionDesk} from '@/lib/venue/public-shadow-policy.mjs';
import {newestInquiry,reviewReason,draftCopy} from '@/lib/venue/inquiry-guide';
import Concierge from './Concierge';
import {draftGate} from '@/lib/venue/concierge-policy';
import {currentStaff} from '@/lib/venue/access';
import {canSuggestConciergeReply,weddingInquiriesHref} from '@/lib/venue/staff-console-policy.mjs';
import {screen,interpret} from '@/lib/venue/concierge';
async function probeAI(){
 'use server';
 if((await currentStaff())?.role!=='owner')return 'Owner access required.';
 const missing=[!process.env.OPENAI_API_KEY?'OpenAI API key':''].filter(Boolean);
 if(missing.length)return 'Missing '+missing.join(' and ')+'. Using approved answers only.';
 const test=await interpret('',true);
 if(test.diagnostic)return 'AI service returned '+test.diagnostic+'. Using approved answers only.';
 return test.modelUsed?'AI verified for tours and capacity. No customer data used.':'Model check failed. Using approved answers only.';
}
async function suggest(key:string,verified:boolean){
 'use server';
 const staff=await currentStaff();
 if(!canSuggestConciergeReply(staff)||!/^\w{32}$/.test(key))return 'Management access required.';
 const sql=database();
 const [m]=await sql`with latest as (
 select c.*,exists(select 1 from pms_private.desk_correspondence h where h.thread=c.thread and h.side='Sent' and h.stamp<c.stamp) as replied
 from pms_private.desk_correspondence c where md5(thread)=${key} order by stamp desc,(side='Sent') desc limit 1
 ) select l.subject,l.body,l.side,l.replied,coalesce(p.provenance,'unknown') as provenance,
 (coalesce(p.suppressed,false) or exists(select 1 from pms_private.outlook_capture a
 where (a.external_id=l.mid or a.thread_id=l.thread) and (a.decision='Suppress contact' or
 exists(select 1 from pms_private.contact_suppression s where s.channel='email' and lower(s.normalized_destination)=lower(a.reply_address)) or
 exists(select 1 from venue_leads v where lower(v.email)=lower(a.reply_address) and v.opted_out)))) as suppressed,
 exists(select 1 from pms_private.outlook_capture a where a.external_id=l.mid and a.decision='Review contact preferences') as "contactReview",
 (select a.thread_stop from pms_private.outlook_capture a where a.external_id=l.mid order by a.received_at desc limit 1) as "threadStop",
 (select a.decision from pms_private.outlook_capture a where a.external_id=l.mid order by a.received_at desc limit 1) as "capturedDecision"
 from latest l left join pms_private.desk_concierge_provenance p on p.mid=l.mid`;
 if(!m)return 'No incoming message available.';
 const hold=draftGate({side:m.side,provenance:m.provenance,verified:verified===true,suppressed:m.suppressed,contactReview:m.contactReview,threadStop:m.threadStop,capturedDecision:m.capturedDecision});
 if(hold)return hold;
 const fresh=newestInquiry(String(m.body||''));
 if(!fresh)return 'Open the original message in Outlook before replying.';
 const question=String(m.subject||'').slice(0,180)+' '+fresh;
 const reason=reviewReason(question);
 if(reason)return reason;
 if(screen(question).topics.includes('escalate'))return 'Personal review needed. Check the request before replying.';
 const intent=await interpret(question,false,true);
 if(intent.topics.includes('escalate'))return 'Personal review needed. Check the request before replying.';
 const facts=await sql<{topic:string;answer:string}[]>`select topic,answer from venue_facts where enabled order by topic`;
 const copy=draftCopy(question,intent.topics,facts,!m.replied&&!/^re:/i.test(String(m.subject||'')));
 if(!copy)return 'Review this question personally. No approved answer matches.';
 return (intent.modelUsed?'AI-assisted draft':'Approved-answer draft')+' · Nothing sent\n\n'+copy;
}
import Reports from './Reports';
import Agenda from './Agenda';
import {validDay} from '@/lib/pms/calendar.mjs';
import {checkConversation} from './mail';
import {database} from '@/lib/venue/db';
import css from './desk.module.css';
import {draftInvoice,checkDraft} from './draft';
const money=(x:unknown)=>Number(x).toLocaleString('en-US',{style:'currency',currency:'USD'});
const when=(d:string)=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
export default async function LodgeDesk({tab,q,page,filter,conversation,from,to,side}:{from:string;to:string;side:string;conversation:string,tab:string,q:string,page:number,filter:string}){
 const staff=await currentStaff();
 if(!staff||staff.email==='bootstrap')return null;
 const sql=database(),staffOnly=staff.role==='staff';
 const alerts=['home','invoices','events'].includes(tab)?await sql`select * from pms_private.lodge_alerts where reason like 'Date conflict%' order by arrival`:[];
 const warning=alerts.length>0?<div className={css.warn}><strong>Reservation dates or payment links need review</strong><p>Keep the affected nights blocked. Verify the signed agreement and invoice before collecting payment or changing availability.</p>{alerts.map(a=><p key={a.reservation_id}><a href={'/operations/stays?ref='+a.reservation_id}>{a.name} · {when(a.arrival)} – {when(a.departure)}</a><br/><small>{a.reason}</small></p>)}</div>:null;
 if(tab==='search'){
 const rows=await sql`select * from (select 'Reservation' as kind,concat_ws(' · ',guest,arrival,channel) as label,reservation_id as ref from pms_private.desk_stays left join pms_private.lodge_stay_guest on stay_id=reservation_id where strpos(lower(concat_ws(' ',guest,reservation_id)),lower(${q}))>0 order by arrival desc limit 10) a union all
 (select 'Invoice',concat_ws(' · ',customer,'#'||doc,'Open $'||open_balance),doc from pms_private.lodge_live_register where strpos(lower(concat_ws(' ',customer,doc)),lower(${q}))>0 order by due desc limit 10) union all
 (select 'Wedding inquiry',concat_ws(' · ',name,inquiry_date,source_raw),coalesce(nullif(email,''),nullif(name,''),legacy_key) from venue_legacy_leads where event_type_raw ilike 'Wedding%' and strpos(lower(concat_ws(' ',name,email,phone_raw)),lower(${q}))>0 order by inquiry_date desc nulls last limit 10) ${staffOnly?sql``:sql`union all
 (select 'Mail',subject,md5(thread) from pms_private.desk_correspondence where strpos(lower(concat_ws(' ',subject,body)),lower(${q}))>0 order by stamp desc limit 10)`}`;
 return <>{rows.length?rows.map((r,i)=><article key={i}><small>{r.kind}</small><br/><a href={(r.kind==='Mail'?'?tab=history&conversation=':r.kind==='Invoice'?'?tab=invoices&filter=all&q=':r.kind==='Wedding inquiry'?'?tab=events&q=':'/operations/stays?status=all&ref=')+encodeURIComponent(r.ref)}>{r.label||'Open record'}</a></article>):<p>{staffOnly?'No matching stays, invoices or wedding inquiries.':'No matching stays, invoices, wedding inquiries or email.'}</p>}</>
 }
 if(tab==='events'){
 const leads=await sql`select legacy_key,name,email,phone_raw,appointment_outcome_raw,salesperson_raw,source_raw,stage_raw,inquiry_date::text as day,appointment_date::text as tour,event_date_unverified::text as requested from venue_legacy_leads where event_type_raw ilike 'Wedding%' and strpos(lower(concat_ws(' ',name,email,phone_raw,source_raw,stage_raw)),lower(${q}))>0 order by inquiry_date desc nulls last,legacy_key limit 26 offset ${(page-1)*25}`;
 return <>{warning}<h2 id="couples">Couples &amp; inquiries</h2><form><input type="hidden" name="tab" value="events"/><label>Couple, source or stage<input name="q" defaultValue={q}/></label><button>Find</button></form><small>Imported inquiries · Requested dates are unconfirmed</small>
 <div className="ledger"><table><thead><tr>{['Couple','Inquiry','Source','Stage','Tour','Requested date'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{leads.slice(0,25).map(l=><tr key={l.legacy_key}><td><details><summary>{l.name||'Review inquiry'}</summary>
 <p>{l.email||'No email recorded'}<br/>{l.phone_raw||'No phone recorded'}</p>
 <p>Assigned to {l.salesperson_raw||'unassigned'}<br/>Tour outcome · {l.appointment_outcome_raw||'Unrecorded'}</p>
 {l.name&&<a href={'?tab=search&q='+encodeURIComponent(l.name)}>Find stays and invoices</a>}
 {!staffOnly&&(l.email||l.name)&&<p><a href={'?tab=history&q='+encodeURIComponent(l.email||l.name)}>Find conversations</a></p>}
 <a href="?tab=tours#book">Schedule a tour</a>
 </details></td><td>{l.day}</td><td>{l.source_raw}</td><td>{l.stage_raw}</td><td>{l.tour||'—'}</td><td>{l.requested||'—'}</td></tr>)}</tbody></table></div>  {!leads.length&&<p>No wedding leads match this search.</p>}<p>{page>1&&<a href={'?tab=events&q='+encodeURIComponent(q)+'&page='+(page-1)}>Previous</a>} · Page {page} · {leads.length>25&&<a href={'?tab=events&q='+encodeURIComponent(q)+'&page='+(page+1)}>Next</a>}</p></>
 }
 if(tab==='home'){
 const [r]=await sql`with d as (select (now() at time zone 'America/Chicago')::date today)
 select (select count(*) from pms_private.desk_migrated where first_day=today and label like 'Stay %') arrivals,
 (select count(*) from pms_private.desk_migrated where last_day=today and label like 'Stay %') departures,
 (select count(*) from venue_legacy_leads where inquiry_date>=today-7 and event_type_raw ilike 'Wedding%') weddings,
 (select count(*) from pms_private.lodge_live_register where overdue) bills,today::text as today from d`;
 const moves=await sql`select u.name,substring(d.label from 7) as ref,g.guest,case when last_day=${r.today}::date then 'Check out' else 'Arrive' end movement from pms_private.desk_migrated d join pms_private.desk_units u using(resource_id) left join pms_private.lodge_stay_guest g on g.stay_id=substring(d.label from 7) where label like 'Stay %' and ${r.today}::date in (first_day,last_day) order by last_day,u.name`;
 const due=await sql`select doc,customer,due,open_balance from pms_private.lodge_live_register where open_balance>0 and due between ${r.today} and (${r.today}::date+7)::text order by due limit 5`;
 const inbox=await sql`select subject,decision from pms_private.outlook_capture order by received_at desc limit 4`;
 const [night]=await sql`with occupied as (select resource_id,label like 'Stay %' as booked from pms_private.desk_migrated where first_day<=${r.today}::date and last_day>${r.today}::date
 union all select resource_id,false from pms_private.lodge_busy where first_day<=${r.today}::date and last_day>${r.today}::date
 union all select resource_id,false from pms_private.desk_closed where arrival<=${r.today}::date and (departure is null or departure>${r.today}::date)
 union all select resource_id,false from pms_private.rehearsal_block where released_at is null and arrival<=${r.today}::date and departure>${r.today}::date)
 select count(distinct resource_id)filter(where booked) booked,count(distinct resource_id) affected from occupied`;
 return <><div id="attention">{warning}</div><div className={css.actions}><a href="/operations?tab=tours#book">Schedule tour</a><a href="/operations?tab=invoices#draft">Prepare invoice</a><a href="/operations/calendar">View calendar</a></div>
 <div className={css.grid}><a href="/operations/calendar?view=day"><b>{r.arrivals}</b>Arrivals today</a><a href="/operations/calendar?view=day"><b>{r.departures}</b>Departures today</a><a href={weddingInquiriesHref(staff.role)}><b>{r.weddings}</b>Recent wedding inquiries</a><a href="/operations?tab=invoices&filter=overdue"><b>{r.bills}</b>Past due in QuickBooks</a></div>
 <div className={css.grid}><div className={css.card}><h2>{when(r.today)}</h2>{moves.length?moves.map((m,i)=><p key={i}><strong>{m.movement}</strong> · {m.name} · <a href={'/operations/stays?ref='+encodeURIComponent(m.ref)}>{m.guest||'View stay'}</a></p>):<p>No arrivals or departures recorded.</p>}<p>{night.booked} of 8 lodging units booked tonight · {night.affected} booked or blocked</p><a href="/operations/team#tasks">Housekeeping & maintenance</a>
 <h2>Recent lead mail</h2>{inbox.map((m,i)=><p key={i}>{staffOnly?<span>{m.subject||'Lead received'}</span>:<a href={'?tab=history&q='+encodeURIComponent(m.subject||'')}>{m.subject||'Open mail'}</a>}<br/><small>{m.decision}</small></p>)}{!inbox.length&&<p>No captured messages.</p>}
 <h2>Due within a week</h2>{due.map(b=><p key={b.doc}><a href={'?tab=invoices&filter=all&q='+encodeURIComponent(b.doc)}>{b.customer}</a> · {money(b.open_balance)} · {when(b.due)}</p>)}{!due.length&&<p>No upcoming open invoices in this snapshot.</p>}</div>
 <div className={css.card}><Agenda/></div></div>
 <small>Central time · Stays imported Dec 18, 2026. Verify changes before promising availability.</small></>}
 if(tab==='invoices'||tab==='results'){
 const [totals]=await sql`select max(observed) as checked,count(*) filter(where overdue) n,sum(open_balance) filter(where overdue) balance,count(*) filter(where open_balance=0) closed,count(*) filter(where overdue and future_stay) upcoming,count(*)filter(where open_balance>0 and open_balance<total) partial from pms_private.lodge_live_register`;
 const summary=<><h2>Invoice balances</h2><p>QuickBooks · {totals.checked} CT · USD · Check receipts before collecting</p><div className={css.grid}><a href="?tab=invoices&filter=overdue"><b>{money(totals.balance)}</b>{totals.n} past due</a><a href="?tab=invoices&filter=future"><b>{totals.upcoming}</b>Include future stays</a><a href="?tab=invoices&filter=partial"><b>{totals.partial}</b>Partial balances</a><a href="?tab=invoices&filter=closed"><b>{totals.closed}</b>Zero balance</a></div></>;
 if(tab==='results'){
 const charges=await sql`select * from pms_private.desk_charge_summary order by category`;
 const snapshot=await sql<Record<string,string>[]>`select arrival::text,departure::text,guest,case channel when 'airbnbOfficial' then 'Airbnb' else coalesce(channel,'Unknown') end as channel,case listing_id::text when '164818' then 'Glamping 1' when '164819' then 'Waterfall 2' when '164820' then 'Main Lodge' when '164821' then 'Glamping 2' when '164822' then 'Waterfall 1' when '178233' then 'Waterfall 3' when '420804' then 'Shop House' when '420807' then 'Enclave' else 'Other' end as unit from pms_private.desk_stays left join pms_private.lodge_stay_guest on stay_id=reservation_id where source_status in ('new','modified')`;
 const blocks=await sql<Record<string,string>[]>`select name as unit,arrival::text a,coalesce(departure,'2099-12-31'::date)::text b,case when departure is null then 'Paused' when expires_at is not null then 'Temporary hold' else reason end reason from pms_private.desk_closed join pms_private.desk_units using(resource_id)
 union all select name,first_day::text,last_day::text,'Imported block' from pms_private.desk_migrated join pms_private.desk_units using(resource_id) where label='Blocked'
 union all select name,arrival::text,departure::text,'Temporary hold' from pms_private.rehearsal_block join pms_private.desk_units using(resource_id) where released_at is null
 union all select name,first_day::text,last_day::text,case when provider='Hostaway' then 'Hostaway current block' else 'Channel block' end from pms_private.lodge_busy join pms_private.desk_units using(resource_id)`;
 const register=await sql<Record<string,string>[]>`select doc,due,customer,total::text,open_balance::text from pms_private.lodge_live_register`;
 return <><Reports blocks={Array.from(blocks)} stays={Array.from(snapshot)} bills={Array.from(register)} stamp={new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date())}/>{summary}<h2>Stripe payment review</h2><p>December 19, 2026 · Captured USD before fees. Rental activity and unmatched payments are separate from lodging.</p>
 <div className={css.scroll}><table><thead><tr><th>Group</th><th>Charges</th><th>Captured</th></tr></thead><tbody>{charges.map(c=><tr key={c.category}><td>{c.category}</td><td>{c.n}</td><td>{money(c.captured)}</td></tr>)}</tbody></table></div></>
 }
 const bills=await sql`select *,count(*)over() n from pms_private.lodge_live_register where strpos(lower(concat_ws(' ',customer,doc)),lower(${q}))>0 and case ${filter}::text when 'future' then overdue and future_stay when 'closed' then open_balance=0 when 'partial' then open_balance>0 and open_balance<total when 'all' then true else overdue end order by due,doc limit 30 offset ${(page-1)*30}`;
 const drafts=await sql`select d.id,d.customer,d.email,d.description,d.amount,d.service_day::text as day,d.due::text due,q.state,q.matched_name,q.invoice_id,q.number from pms_private.desk_drafts d left join pms_private.invoice_queue q on d.id=q.draft order by d.created_at desc limit 30`;
 const contextAvailable=await sql`select exists(select 1 from information_schema.columns where table_schema='pms_private' and table_name='desk_drafts' and column_name='event_window_id') as ready`.then(r=>r[0]?.ready===true).catch(()=>false);
 const bookingLinks=contextAvailable?await sql`select 'event:'||id::text as ref,label||' · '||to_char(starts_at at time zone 'America/Chicago','Mon DD, YYYY') as title from venue_event_windows where state='booked' or (state='held' and expires_at>now()) union all select 'reservation:'||r.id::text,coalesce(c.name,'Native reservation')||' · '||r.kind||' · '||coalesce(r.external_id,r.id::text) from pms_private.reservation r left join pms_private.customer c on r.customer_id=c.id where r.kind in ('wedding','cabin') and (r.state='confirmed' or (r.state='held' and r.hold_expires_at>now())) order by title limit 100`: [];
 const contexts=contextAvailable?await sql`select d.id,d.payment_milestone,d.contract_review_ref,d.contract_reviewed_at,coalesce(w.label,r.external_id,r.id::text) booking from pms_private.desk_drafts d left join venue_event_windows w on w.id=d.event_window_id left join pms_private.reservation r on r.id=d.reservation_link_id where d.event_window_id is not null or d.reservation_link_id is not null order by d.created_at desc limit 30`: [];
 const link=(p:number)=>'/operations?'+new URLSearchParams({tab,q,filter,page:String(p)})+'#bills';
 const issue=!staffOnly&&isolatedProductionDesk()&&process.env.HHL_ENABLE_INVOICE_POSTING==='true';
 const services=issue?await sql`select id,label from pms_private.invoice_items where checked_at>now()-interval '15 minutes' order by label`:[];
 const reasons:Record<string,string>={customer:'Check customer and email in QuickBooks. One active match is required.',email:'Check this email in QuickBooks.',duplicate:'Possible duplicate or disputed booking. Review in QuickBooks.',service:'Review service and tax treatment in QuickBooks.',ready:'Customer matched. Confirm the signed amount and payment schedule.',posting:'Check QuickBooks before proceeding. Do not create another invoice.',verify:'Verify invoice details in QuickBooks.',issued:'Created in QuickBooks. Open to review delivery.'};
 const qb=(id:string)=>'https://qbo.intuit.com/app/invoice?txnId='+encodeURIComponent(id);
 return <>{warning}{summary}{!staffOnly&&<p><a href="/operations/cabin-payments">Cabin payment review</a></p>}<details open className={css.editor} id="draft"><summary>Prepare an invoice</summary>
 <p>Local draft only. Saving won’t bill the guest, email them or hold dates.</p>{staffOnly&&<p>Scott or the owner verifies the provider match and approves live QuickBooks posting.</p>}<form action={draftInvoice}>
 <label>Customer<input name="name" maxLength={100} required/></label><label>Email<input type="email" name="email" required/></label><label className={css.wide}>Service or package<input placeholder="Package, spaces included and payment milestone" name="desc" maxLength={300} required/></label><label>Event or stay date<input name="day" type="date" required/></label><label>Due date<input name="due" type="date" required/></label><label>Amount due (USD)<input name="amount" type="number" min="0.01" step=".01" required/></label> {contextAvailable&&<><label className={css.wide}>Link to current wedding or native reservation (optional)<select name="bookingLink"><option value="">Standalone invoice draft</option>{bookingLinks.map(b=><option key={b.ref} value={b.ref}>{b.title}</option>)}</select></label><label>Payment milestone<select name="milestone"><option value="">No linked schedule</option><option value="deposit">Initial deposit</option><option value="second_deposit">Second deposit</option><option value="balance">Final balance</option><option value="full">Full amount</option><option value="other">Other agreed amount</option></select></label><label>Signed agreement reference (optional)<input name="contractRef" maxLength={200} placeholder="Internal agreement reference"/></label><label className={css.wide}><input type="checkbox" name="contractVerified" value="yes"/> I reviewed the signed agreement, amount and due date. This records staff review only, not contract acceptance or payment.</label></>}<button>Save draft</button></form></details>
 <section id="drafts">{!!drafts.length&&<><h3>Invoice review</h3>{drafts.map(d=><details key={d.id} className={css.editor}><summary>{d.customer} · {money(d.amount)} · Due {when(d.due)}</summary>
 <p>{d.email} · {d.description} · {when(d.day)}</p>{contexts.filter(c=>c.id===d.id).map(c=><p key={c.id}>Linked: {c.booking} · {String(c.payment_milestone).replaceAll('_',' ')} · {c.contract_reviewed_at?'Agreement reviewed by staff':'Agreement needs verification'}{c.contract_review_ref&&' · '+c.contract_review_ref}</p>)}<p>{d.matched_name&&<strong>{d.matched_name} · </strong>}{reasons[d.state]||'Draft saved. Check the customer and possible duplicates.'}</p>
 {d.invoice_id?<a href={qb(d.invoice_id)} target="_blank" rel="noreferrer">Open QuickBooks invoice {d.number}</a>:!staffOnly&&!coexistenceRequested()&&d.state!=='posting'&&<form action={checkDraft}><input type="hidden" name="draft" value={d.id}/><button name="action" value="review">Check QuickBooks</button></form>}
 {d.state==='ready'&&issue&&<form action={checkDraft}><input type="hidden" name="draft" value={d.id}/><label>Non-taxable service<select required name="item" defaultValue=""><option value="">Choose service</option>{services.map(i=><option key={i.id} value={i.id}>{i.label}</option>)}</select></label><label><input required type="checkbox" name="confirm" value="yes"/> I verified the customer, signed amount, tax treatment and due date. This creates a live balance.</label><button name="action" value="issue">Create in QuickBooks without emailing</button></form>}
 </details>)}</>}</section>
 <p className={css.warn}>Check the signed payment schedule and recent receipts first. A package invoice may cover multiple stays.</p>
 <form id="bills"><input type="hidden" name="tab" value="invoices"/><label>Customer or invoice<input name="q" defaultValue={q}/></label><label>Show<select name="filter" defaultValue={filter}><option value="overdue">Past due</option><option value="future">Future stays past due</option><option value="partial">Partial balances</option><option value="closed">Zero balance</option><option value="all">All invoices</option></select></label><button>Search</button></form>
 <div className={css.scroll}><table><thead><tr><th>Customer</th><th>Due</th><th>Total</th><th>Open</th><th>Review</th></tr></thead><tbody>{bills.map((b,i)=><tr key={i}><td>{b.customer}<br/><small>{Number(b.open_balance)===0?'Zero balance':(b.overdue?'Overdue · ':'')+(Number(b.open_balance)<Number(b.total)?'Partially paid':'Issued')}</small><br/><a href={'/operations/stays?ref='+encodeURIComponent(b.doc)}>Invoice {b.doc}</a><br/><a href={qb(b.txn)} target="_blank" rel="noreferrer">QuickBooks ↗</a></td><td>{b.due?when(b.due):'Unknown'}</td><td>{money(b.total)}</td><td>{money(b.open_balance)}</td><td>{b.future_stay?'Future stay':b.venue_line?'Venue package':b.overdue?'Check receipts':'—'}</td></tr>)}</tbody></table></div>
 <p>{bills[0]?.n||0} invoices · {page>1&&<a href={link(page-1)}>Previous</a>} {page*30<Number(bills[0]?.n)&&<a href={link(page+1)}>Next</a>}</p></>}
 if(tab==='history'){
 if((from&&!validDay(from))||(to&&!validDay(to))||(from&&to&&from>to))return <p role="alert">Check the date range. <a href="?tab=history">Reset dates</a></p>;
 const mail=await sql`select md5(thread) as thread_key,subject,side,body,to_char(stamp at time zone 'America/Chicago','Mon DD, YYYY FMHH12:MI AM') sent from pms_private.desk_correspondence where (${side}::text='' or side=${side}) and (stamp at time zone 'America/Chicago')::date between ${from||'2000-01-01'}::date and ${to||'2099-12-31'}::date and (${conversation}::text='' or md5(thread)=${conversation}) and (${q}::text='' or strpos(lower(concat_ws(' ',subject,body)),lower(${q}))>0) order by stamp desc limit 25 offset ${(page-1)*25}`;
 return <><h2>Business email</h2><details><summary>Concierge</summary><p>Horsehead AI Concierge prepares drafts for staff review only. Confirm the latest guest inquiry and sender in Outlook; check dates and rates before sending manually in Outlook. A sender domain or sent folder is not proof of employee or automation authorship.</p>{(await currentStaff())?.role==='owner'&&<Concierge run={probeAI} label="Test AI with sample inquiry"/>}</details>{conversation&&<p role="status">Conversation history · Use Check Outlook replies to refresh. <a href="?tab=history">All messages</a></p>}<form><input type="hidden" name="tab" value="history"/><label>Name, cabin or message text<input name="q" defaultValue={q}/></label>
 <label>Direction<select name="side" defaultValue={side}><option value="">Both</option><option>Sent</option><option>Received</option></select></label>
 <label>From<input type="date" name="from" defaultValue={from}/></label><label>Through<input type="date" name="to" defaultValue={to}/></label><button>Search</button></form><p>Approved lead folders and matching Outlook conversations · Central time</p>{mail.map((m,i)=><details key={i}><summary>{m.side} · {m.subject||'No subject'} · {m.sent}</summary><p style={{whiteSpace:'pre-wrap'}}>{m.body}</p>{m.thread_key&&m.side==='Received'&&<Concierge run={suggest.bind(null,String(m.thread_key))} label="Prepare reply" verifySender/>}{m.thread_key&&<form action={checkConversation}><input type="hidden" name="key" value={m.thread_key}/><button>Check Outlook replies</button></form>}</details>)}{!mail.length&&<p>No matching mail.</p>}
 {mail.length===25&&<a href={'?tab=history&q='+encodeURIComponent(q)+'&conversation='+encodeURIComponent(conversation)+'&from='+from+'&to='+to+'&side='+encodeURIComponent(side)+'&page='+(page+1)}>Older messages</a>}</>}
 return null
}
