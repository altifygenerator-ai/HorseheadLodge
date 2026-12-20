import Reports from './Reports';
import Agenda from './Agenda';
import {validDay} from '@/lib/pms/calendar.mjs';
import {checkConversation} from './mail';
import {database} from '@/lib/venue/db';
import css from './desk.module.css';
import {draftInvoice} from './draft';
const money=(x:unknown)=>Number(x).toLocaleString('en-US',{style:'currency',currency:'USD'});
const when=(d:string)=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
export default async function LodgeDesk({tab,q,page,filter,conversation,from,to,side}:{from:string;to:string;side:string;conversation:string,tab:string,q:string,page:number,filter:string}){
 const sql=database();
 const alerts=['home','invoices','events'].includes(tab)?await sql`select * from pms_private.lodge_alerts where reason like 'Date conflict%' order by arrival`:[];
 const warning=alerts.length>0?<div className={css.warn}><strong>Wedding dates need confirmation · Invoice 1839</strong><p>Keep both Main Lodge stays blocked. Verify the signed dates and guest before collecting payment.</p>{alerts.map(a=><a key={a.reservation_id} href={'/operations/stays?ref='+a.reservation_id}>{when(a.arrival)} – {when(a.departure)}  </a>)}</div>:null;
 if(tab==='search'){
 const rows=await sql`select * from (select 'Reservation' as kind,concat_ws(' · ',guest,arrival,channel) as label,reservation_id as ref from pms_private.desk_stays left join pms_private.lodge_stay_guest on stay_id=reservation_id where strpos(lower(concat_ws(' ',guest,reservation_id)),lower(${q}))>0 order by arrival desc limit 10) a union all
 (select 'Invoice',concat_ws(' · ',customer,'#'||doc,'Open $'||open_balance),doc from pms_private.desk_bills where strpos(lower(concat_ws(' ',customer,doc)),lower(${q}))>0 order by due desc limit 10) union all
 (select 'Mail',subject,md5(thread) from pms_private.desk_correspondence where strpos(lower(concat_ws(' ',subject,body)),lower(${q}))>0 order by stamp desc limit 10)`;
 return <>{rows.length?rows.map((r,i)=><article key={i}><small>{r.kind}</small><br/><a href={(r.kind==='Mail'?'?tab=history&conversation=':r.kind==='Invoice'?'?tab=invoices&filter=all&q=':'/operations/stays?status=all&ref=')+encodeURIComponent(r.ref)}>{r.label||'Open record'}</a></article>):<p>No matching stays, invoices or email.</p>}</>
 }
 if(tab==='events'){
 const leads=await sql`select legacy_key,name,email,phone_raw,appointment_outcome_raw,salesperson_raw,source_raw,stage_raw,inquiry_date::text as day,appointment_date::text as tour,event_date_unverified::text as requested from venue_legacy_leads where event_type_raw ilike 'Wedding%' and strpos(lower(concat_ws(' ',name,email,source_raw,stage_raw)),lower(${q}))>0 order by inquiry_date desc nulls last,legacy_key limit 26 offset ${(page-1)*25}`;
 return <>{warning}<h2>Couples &amp; inquiries</h2><form><input type="hidden" name="tab" value="events"/><label>Couple, source or stage<input name="q" defaultValue={q}/></label><button>Find</button></form><small>Imported inquiries · Requested dates are unconfirmed</small>
 <div className="ledger"><table><thead><tr>{['Couple','Inquiry','Source','Stage','Tour','Requested date'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{leads.slice(0,25).map(l=><tr key={l.legacy_key}><td><details><summary>{l.name||'Review inquiry'}</summary>
 <p>{l.email||'No email recorded'}<br/>{l.phone_raw||'No phone recorded'}</p>
 <p>Assigned to {l.salesperson_raw||'unassigned'}<br/>Tour outcome · {l.appointment_outcome_raw||'Unrecorded'}</p>
 {l.name&&<a href={'?tab=search&q='+encodeURIComponent(l.name)}>Find stays and invoices</a>}
 {(l.email||l.name)&&<p><a href={'?tab=history&q='+encodeURIComponent(l.email||l.name)}>Find conversations</a></p>}
 <a href="?tab=tours#book">Schedule a tour</a>
 </details></td><td>{l.day}</td><td>{l.source_raw}</td><td>{l.stage_raw}</td><td>{l.tour||'—'}</td><td>{l.requested||'—'}</td></tr>)}</tbody></table></div>  {!leads.length&&<p>No wedding leads match this search.</p>}<p>{page>1&&<a href={'?tab=events&q='+encodeURIComponent(q)+'&page='+(page-1)}>Previous</a>} · Page {page} · {leads.length>25&&<a href={'?tab=events&q='+encodeURIComponent(q)+'&page='+(page+1)}>Next</a>}</p></>
 }
 if(tab==='home'){
 const [r]=await sql`with d as (select (now() at time zone 'America/Chicago')::date today)
 select (select count(*) from pms_private.desk_migrated where first_day=today and label like 'Stay %') arrivals,
 (select count(*) from pms_private.desk_migrated where last_day=today and label like 'Stay %') departures,
 (select count(*) from venue_legacy_leads where inquiry_date>=today-7 and event_type_raw ilike 'Wedding%') weddings,
 (select count(*) from pms_private.desk_bills where overdue) bills,today::text as today from d`;
 const moves=await sql`select u.name,substring(d.label from 7) as ref,g.guest,case when last_day=${r.today}::date then 'Check out' else 'Arrive' end movement from pms_private.desk_migrated d join pms_private.desk_units u using(resource_id) left join pms_private.lodge_stay_guest g on g.stay_id=substring(d.label from 7) where label like 'Stay %' and ${r.today}::date in (first_day,last_day) order by last_day,u.name`;
 const due=await sql`select doc,customer,due,open_balance from pms_private.desk_bills where open_balance>0 and due between ${r.today} and (${r.today}::date+7)::text order by due limit 5`;
 const inbox=await sql`select subject,decision from pms_private.outlook_capture order by received_at desc limit 4`;
 const [night]=await sql`select count(distinct resource_id)filter(where label like 'Stay %') booked,count(distinct resource_id) affected from pms_private.desk_migrated where first_day<=${r.today}::date and last_day>${r.today}::date`;
 return <><div id="attention">{warning}</div><div className={css.actions}><a href="/operations?tab=tours#book">Schedule tour</a><a href="/operations?tab=invoices#draft">Prepare invoice</a><a href="/operations/calendar">View calendar</a></div>
 <div className={css.grid}><a href="/operations/calendar?view=day"><b>{r.arrivals}</b>Arrivals today</a><a href="/operations/calendar?view=day"><b>{r.departures}</b>Departures today</a><a href="/operations/team"><b>{r.weddings}</b>Recent wedding inquiries</a><a href="/operations?tab=invoices&filter=overdue"><b>{r.bills}</b>Past due in QuickBooks</a></div>
 <div className={css.grid}><div className={css.card}><h2>{when(r.today)}</h2>{moves.length?moves.map((m,i)=><p key={i}><strong>{m.movement}</strong> · {m.name} · <a href={'/operations/stays?ref='+encodeURIComponent(m.ref)}>{m.guest||'View stay'}</a></p>):<p>No arrivals or departures recorded.</p>}<p>{night.booked} of 8 lodging units booked tonight · {night.affected} booked or blocked</p><a href="/operations/team#tasks">Housekeeping & maintenance</a>
 <h2>Recent lead mail</h2>{inbox.map((m,i)=><p key={i}><a href={'?tab=history&q='+encodeURIComponent(m.subject||'')}>{m.subject||'Open mail'}</a><br/><small>{m.decision}</small></p>)}{!inbox.length&&<p>No captured messages.</p>}
 <h2>Due within a week</h2>{due.map(b=><p key={b.doc}><a href={'?tab=invoices&filter=all&q='+encodeURIComponent(b.doc)}>{b.customer}</a> · {money(b.open_balance)} · {when(b.due)}</p>)}{!due.length&&<p>No upcoming open invoices in this snapshot.</p>}</div>
 <div className={css.card}><Agenda/></div></div>
 <small>Central time · Stays imported Dec 18, 2026. Verify changes before promising availability.</small></>}
 if(tab==='invoices'||tab==='results'){
 const [totals]=await sql`select count(*) filter(where overdue) n,sum(open_balance) filter(where overdue) balance,count(*) filter(where open_balance=0) closed,count(*) filter(where overdue and future_stay) upcoming,count(*)filter(where open_balance>0 and open_balance<total) partial from pms_private.desk_bills`;
 const summary=<><h2>Invoice balances</h2><p>QuickBooks import · USD · Check recent payments before collecting</p><div className={css.grid}><a href="?tab=invoices&filter=overdue"><b>{money(totals.balance)}</b>{totals.n} past due</a><a href="?tab=invoices&filter=future"><b>{totals.upcoming}</b>Include future stays</a><a href="?tab=invoices&filter=partial"><b>{totals.partial}</b>Partial balances</a><a href="?tab=invoices&filter=closed"><b>{totals.closed}</b>Zero balance</a></div></>;
 if(tab==='results'){
 const charges=await sql`select * from pms_private.desk_charge_summary order by category`;
 const snapshot=await sql<Record<string,string>[]>`select arrival::text,departure::text,guest,case channel when 'airbnbOfficial' then 'Airbnb' else coalesce(channel,'Unknown') end as channel,case listing_id::text when '164818' then 'Glamping 1' when '164819' then 'Waterfall 2' when '164820' then 'Main Lodge' when '164821' then 'Glamping 2' when '164822' then 'Waterfall 1' when '178233' then 'Waterfall 3' when '420804' then 'Shop House' when '420807' then 'Enclave' else 'Other' end as unit from pms_private.desk_stays left join pms_private.lodge_stay_guest on stay_id=reservation_id where source_status in ('new','modified')`;
 const blocks=await sql<Record<string,string>[]>`select name as unit,arrival::text a,coalesce(departure,'2099-12-31'::date)::text b,case when departure is null then 'Paused' when expires_at is not null then 'Temporary hold' else reason end reason from pms_private.desk_closed join pms_private.desk_units using(resource_id)
 union all select name,first_day::text,last_day::text,'Imported block' from pms_private.desk_migrated join pms_private.desk_units using(resource_id) where label='Blocked'
 union all select name,arrival::text,departure::text,'Temporary hold' from pms_private.rehearsal_block join pms_private.desk_units using(resource_id) where released_at is null
 union all select name,first_day::text,last_day::text,'Channel block' from pms_private.lodge_busy join pms_private.desk_units using(resource_id)`;
 const register=await sql<Record<string,string>[]>`select doc,due,customer,total::text,open_balance::text from pms_private.desk_bills`;
 return <><Reports blocks={Array.from(blocks)} stays={Array.from(snapshot)} bills={Array.from(register)} stamp={new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date())}/>{summary}<h2>Stripe payment review</h2><p>December 19, 2026 · Captured USD before fees. Rental activity and unmatched payments are separate from lodging.</p>
 <div className={css.scroll}><table><thead><tr><th>Group</th><th>Charges</th><th>Captured</th></tr></thead><tbody>{charges.map(c=><tr key={c.category}><td>{c.category}</td><td>{c.n}</td><td>{money(c.captured)}</td></tr>)}</tbody></table></div></>
 }
 const bills=await sql`select *,count(*)over() n from pms_private.desk_bills where strpos(lower(concat_ws(' ',customer,doc)),lower(${q}))>0 and case ${filter}::text when 'future' then overdue and future_stay when 'closed' then open_balance=0 when 'partial' then open_balance>0 and open_balance<total when 'all' then true else overdue end order by due,doc limit 30 offset ${(page-1)*30}`;
 const drafts=await sql`select customer,description,amount,due::text due from pms_private.desk_drafts order by created_at desc limit 20`;
 const link=(p:number)=>'/operations?'+new URLSearchParams({tab,q,filter,page:String(p)})+'#bills';
 return <>{warning}{summary}<details open className={css.editor} id="draft"><summary>Prepare an invoice</summary>
 <p>Local draft only. Saving won’t bill the guest, email them or hold dates.</p><form action={draftInvoice}>
 <label>Customer<input name="name" maxLength={100} required/></label><label>Email<input type="email" name="email" required/></label><label className={css.wide}>Service or package<input placeholder="Package, spaces included and payment milestone" name="desc" maxLength={300} required/></label><label>Event or stay date<input name="day" type="date" required/></label><label>Due date<input name="due" type="date" required/></label><label>Amount due (USD)<input name="amount" type="number" min="0.01" step=".01" required/></label><button>Save draft</button></form></details>
 {!!drafts.length&&<><h3>Local drafts</h3>{drafts.map((d,i)=><p key={i}>{d.customer} · {d.description} · {money(d.amount)} · Due {when(d.due)}</p>)}</>}
 <p className={css.warn}>Check the signed payment schedule and recent receipts first. A package invoice may cover multiple stays.</p>
 <form id="bills"><input type="hidden" name="tab" value="invoices"/><label>Customer or invoice<input name="q" defaultValue={q}/></label><label>Show<select name="filter" defaultValue={filter}><option value="overdue">Past due</option><option value="future">Future stays past due</option><option value="partial">Partial balances</option><option value="closed">Zero balance</option><option value="all">All invoices</option></select></label><button>Search</button></form>
 <div className={css.scroll}><table><thead><tr><th>Customer</th><th>Due</th><th>Total</th><th>Open</th><th>Review</th></tr></thead><tbody>{bills.map((b,i)=><tr key={i}><td>{b.customer}<br/><small>{Number(b.open_balance)===0?'Zero balance':(b.overdue?'Overdue · ':'')+(Number(b.open_balance)<Number(b.total)?'Partially paid':'Issued')}</small><br/><a href={'/operations/stays?ref='+encodeURIComponent(b.doc)}>Invoice {b.doc}</a></td><td>{b.due?when(b.due):'Unknown'}</td><td>{money(b.total)}</td><td>{money(b.open_balance)}</td><td>{b.future_stay?'Future stay':b.venue_line?'Venue package':b.overdue?'Check receipts':'—'}</td></tr>)}</tbody></table></div>
 <p>{bills[0]?.n||0} invoices · {page>1&&<a href={link(page-1)}>Previous</a>} {page*30<Number(bills[0]?.n)&&<a href={link(page+1)}>Next</a>}</p></>}
 if(tab==='history'){
 if((from&&!validDay(from))||(to&&!validDay(to))||(from&&to&&from>to))return <p role="alert">Check the date range. <a href="?tab=history">Reset dates</a></p>;
 const mail=await sql`select md5(thread) as thread_key,subject,side,body,to_char(stamp at time zone 'America/Chicago','Mon DD, YYYY FMHH12:MI AM') sent from pms_private.desk_correspondence where (${side}::text='' or side=${side}) and (stamp at time zone 'America/Chicago')::date between ${from||'2000-01-01'}::date and ${to||'2099-12-31'}::date and (${conversation}::text='' or md5(thread)=${conversation}) and (${q}::text='' or strpos(lower(concat_ws(' ',subject,body)),lower(${q}))>0) order by stamp desc limit 25 offset ${(page-1)*25}`;
 return <><h2>Business email</h2>{conversation&&<p role="status">Conversation history · Use Check Outlook replies to refresh. <a href="?tab=history">All messages</a></p>}<form><input type="hidden" name="tab" value="history"/><label>Name, cabin or message text<input name="q" defaultValue={q}/></label>
 <label>Direction<select name="side" defaultValue={side}><option value="">Both</option><option>Sent</option><option>Received</option></select></label>
 <label>From<input type="date" name="from" defaultValue={from}/></label><label>Through<input type="date" name="to" defaultValue={to}/></label><button>Search</button></form><p>Approved lead folders and matching Outlook conversations · Central time</p>{mail.map((m,i)=><details key={i}><summary>{m.side} · {m.subject||'No subject'} · {m.sent}</summary><p style={{whiteSpace:'pre-wrap'}}>{m.body}</p>{m.thread_key&&<form action={checkConversation}><input type="hidden" name="key" value={m.thread_key}/><button>Check Outlook replies</button></form>}</details>)}{!mail.length&&<p>No matching mail.</p>}
 {mail.length===25&&<a href={'?tab=history&q='+encodeURIComponent(q)+'&conversation='+encodeURIComponent(conversation)+'&from='+from+'&to='+to+'&side='+encodeURIComponent(side)+'&page='+(page+1)}>Older messages</a>}</>}
 return null
}
