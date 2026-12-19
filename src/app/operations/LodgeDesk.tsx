import {checkConversation} from './mail';
import {database} from '@/lib/venue/db';
import css from './desk.module.css';
import {draftInvoice} from './draft';
const money=(x:unknown)=>Number(x).toLocaleString('en-US',{style:'currency',currency:'USD'});
const when=(d:string)=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
export default async function LodgeDesk({tab,q,page,filter,conversation}:{conversation:string,tab:string,q:string,page:number,filter:string}){
 const sql=database();
 const alerts=['home','invoices','events'].includes(tab)?await sql`select * from pms_private.lodge_alerts where reason like 'Date conflict%' order by arrival`:[];
 const warning=alerts.length>0?<div className={css.warn}><strong>Wedding dates need confirmation · Invoice 1839</strong><p>Keep both Main Lodge stays blocked. Verify the signed dates and guest before collecting payment.</p>{alerts.map(a=><a key={a.reservation_id} href={'/operations/stays?ref='+a.reservation_id}>{when(a.arrival)} – {when(a.departure)}  </a>)}</div>:null;
 if(tab==='events')return warning;
 if(tab==='home'){
 const [r]=await sql`with d as (select (now() at time zone 'America/Chicago')::date today)
 select (select count(*) from pms_private.desk_migrated where first_day=today and label like 'Stay %') arrivals,
 (select count(*) from pms_private.desk_migrated where last_day=today and label like 'Stay %') departures,
 (select count(*) from venue_legacy_leads where inquiry_date>=today-7 and event_type_raw ilike 'Wedding%') weddings,
 (select count(*) from pms_private.desk_bills where overdue) bills,today::text as today from d`;
 const moves=await sql`select u.name,case when last_day=${r.today}::date then 'Check out' else 'Arrive' end movement from pms_private.desk_migrated d join pms_private.desk_units u using(resource_id) where label like 'Stay %' and ${r.today}::date in (first_day,last_day) order by last_day,u.name`;
 const events=await sql`select label,count(*) as copies,to_char(starts_at at time zone 'America/Chicago','Dy, Mon DD · FMHH12:MI AM') slot from pms_private.desk_events where ends_at>now() group by starts_at,label order by starts_at limit 6`;
 return <>{warning}<div className={css.actions}><a href="/operations?tab=tours#book">Schedule tour</a><a href="/operations?tab=invoices#draft">Prepare invoice</a><a href="/operations/calendar">View calendar</a></div>
 <div className={css.grid}><a href="/operations/calendar?view=day"><b>{r.arrivals}</b>Arrivals today</a><a href="/operations/calendar?view=day"><b>{r.departures}</b>Departures today</a><a href="/operations/team"><b>{r.weddings}</b>Recent wedding inquiries</a><a href="/operations?tab=invoices&filter=overdue"><b>{r.bills}</b>Past due in QuickBooks</a></div>
 <div className={css.grid}><div className={css.card}><h2>{when(r.today)}</h2>{moves.length?moves.map((m,i)=><p key={i}>{m.movement} · {m.name}</p>):<p>No arrivals or departures recorded.</p>}<a href="/operations/team">Housekeeping & maintenance</a></div>
 <div className={css.card}><h2>Coming up</h2>{events.map((e,i)=><p key={i}>{e.slot}<br/><strong>{String(e.label).includes('Tour')?'Tour':'Outlook busy time'}{Number(e.copies)>1&&' · '+e.copies+' entries'}</strong></p>)}<a href="/operations?tab=tours">Review tours</a></div></div>
 <small>Central time · Stays imported Dec 18, 2026. Verify changes before promising availability.</small></>}
 if(tab==='invoices'||tab==='results'){
 const [totals]=await sql`select count(*) filter(where overdue) n,sum(open_balance) filter(where overdue) balance,count(*) filter(where open_balance=0) closed,count(*) filter(where overdue and future_stay) upcoming,count(*)filter(where open_balance>0 and open_balance<total) partial from pms_private.desk_bills`;
 const summary=<><h2>Invoice balances</h2><p>QuickBooks · December 19, 2026 · USD</p><div className={css.grid}><a href="?tab=invoices&filter=overdue"><b>{money(totals.balance)}</b>{totals.n} past due</a><a href="?tab=invoices&filter=future"><b>{totals.upcoming}</b>Include future stays</a><a href="?tab=invoices&filter=partial"><b>{totals.partial}</b>Partial balances</a><a href="?tab=invoices&filter=closed"><b>{totals.closed}</b>Zero balance</a></div></>;
 if(tab==='results'){
 const charges=await sql`select * from pms_private.desk_charge_summary order by category`;
 return <>{summary}<h2>Stripe payment review</h2><p>December 19, 2026 · Captured USD before fees. Rental activity and unmatched payments are separate from lodging.</p>
 <div className={css.scroll}><table><thead><tr><th>Group</th><th>Charges</th><th>Captured</th></tr></thead><tbody>{charges.map(c=><tr key={c.category}><td>{c.category}</td><td>{c.n}</td><td>{money(c.captured)}</td></tr>)}</tbody></table></div></>
 }
 const bills=await sql`select *,count(*)over() n from pms_private.desk_bills where strpos(lower(concat_ws(' ',customer,doc)),lower(${q}))>0 and case ${filter}::text when 'future' then overdue and future_stay when 'closed' then open_balance=0 when 'partial' then open_balance>0 and open_balance<total when 'all' then true else overdue end order by due,doc limit 30 offset ${(page-1)*30}`;
 const drafts=await sql`select customer,description,amount,due::text due from pms_private.desk_drafts order by created_at desc limit 20`;
 const link=(p:number)=>'/operations?'+new URLSearchParams({tab,q,filter,page:String(p)})+'#bills';
 return <>{warning}{summary}<details id="draft"><summary>Prepare an invoice</summary>
 <p>Save a draft for review. No QuickBooks invoice, guest email or calendar hold is created.</p><form action={draftInvoice}>
 <label>Customer<input name="name" maxLength={100} required/></label><label>Email<input type="email" name="email" required/></label><label>Service or package<input name="desc" maxLength={300} required/></label><label>Event or stay date<input name="day" type="date" required/></label><label>Due date<input name="due" type="date" required/></label><label>Amount in USD<input name="amount" type="number" min="0.01" step=".01" required/></label><button>Save draft</button></form></details>
 {!!drafts.length&&<><h3>Local drafts</h3>{drafts.map((d,i)=><p key={i}>{d.customer} · {d.description} · {money(d.amount)} · Due {when(d.due)}</p>)}</>}
 <p className={css.warn}>Check the signed payment schedule and recent receipts first. A package invoice may cover multiple stays.</p>
 <form id="bills"><input type="hidden" name="tab" value="invoices"/><label>Customer or invoice<input name="q" defaultValue={q}/></label><label>Show<select name="filter" defaultValue={filter}><option value="overdue">Past due</option><option value="future">Future stays past due</option><option value="partial">Partial balances</option><option value="closed">Zero balance</option><option value="all">All invoices</option></select></label><button>Search</button></form>
 <div className={css.scroll}><table><thead><tr><th>Customer</th><th>Due</th><th>Total</th><th>Open</th><th>Review</th></tr></thead><tbody>{bills.map((b,i)=><tr key={i}><td>{b.customer}<br/><a href={'/operations/stays?ref='+encodeURIComponent(b.doc)}>Invoice {b.doc}</a></td><td>{b.due?when(b.due):'Unknown'}</td><td>{money(b.total)}</td><td>{money(b.open_balance)}</td><td>{b.future_stay?'Future stay':b.venue_line?'Venue package':b.overdue?'Check receipts':'—'}</td></tr>)}</tbody></table></div>
 <p>{bills[0]?.n||0} invoices · {page>1&&<a href={link(page-1)}>Previous</a>} {page*30<Number(bills[0]?.n)&&<a href={link(page+1)}>Next</a>}</p></>}
 if(tab==='history'){
 const mail=await sql`select md5(thread) as thread_key,subject,side,body,to_char(stamp at time zone 'America/Chicago','Mon DD, YYYY FMHH12:MI AM') sent from pms_private.desk_correspondence where (${conversation}::text='' or md5(thread)=${conversation}) and (${q}::text='' or strpos(lower(concat_ws(' ',subject,body)),lower(${q}))>0) order by stamp desc limit 25 offset ${(page-1)*25}`;
 return <><h2>Business email</h2>{conversation&&<p role="status">Outlook Inbox and Sent Items checked for this conversation. <a href="?tab=history">All messages</a></p>}<form><input type="hidden" name="tab" value="history"/><label>Search messages and contacts<input name="q" defaultValue={q}/></label><button>Search</button></form><p>Approved lead folders and matching Outlook conversations · Central time</p>{mail.map((m,i)=><details key={i}><summary>{m.side} · {m.subject||'No subject'} · {m.sent}</summary><p style={{whiteSpace:'pre-wrap'}}>{m.body}</p>{m.thread_key&&<form action={checkConversation}><input type="hidden" name="key" value={m.thread_key}/><button>Check Outlook replies</button></form>}</details>)}{!mail.length&&<p>No matching mail.</p>}
 {mail.length===25&&<a href={'?tab=history&q='+encodeURIComponent(q)+'&conversation='+encodeURIComponent(conversation)+'&page='+(page+1)}>Older messages</a>}</>}
 return null
}
