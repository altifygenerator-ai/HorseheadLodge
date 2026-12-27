import {coexistenceRequested} from '@/lib/venue/public-shadow-policy.mjs';
import {productionDesk} from '@/lib/venue/access';
import Agenda from './Agenda';
import LodgeDesk from './LodgeDesk';
import css from './desk.module.css';
import ReviewPanel from './ReviewPanel';
import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';
import { publishedCalendar, upcomingPublishedWindows } from '@/lib/venue/published-calendar';
import { database } from '@/lib/venue/db';
import { currentStaff } from '@/lib/venue/access';
import {weddingInquiriesHref} from '@/lib/venue/staff-console-policy.mjs';
import { graphConfigured,calendarConfigured } from '@/lib/venue/graph';
import { smsConfigured,smsLive } from '@/lib/venue/sms';
import { tourAvailability,tourTime } from '@/lib/venue/operations';
import {
  approveFact, removeTourHours, resolveLead, resolveTour, retryJob,
  saveTourHours, staffBookTour, staffLogout, reconcileLegacyTour,
} from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Horsehead Operations', robots: { index: false, follow: false } };

const weekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const money = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const statuses: Record<string,string> = {
  scheduled: 'Scheduled', confirmed: 'Confirmed', canceled: 'Canceled', attended: 'Attended', no_show: 'No-show',
};
const sourceNames: Record<string,string> = {
  website: 'Website form', outlook: 'Outlook', 'weddingwire': 'WeddingWire', 'the-knot': 'The Knot',
  eventective: 'Eventective', zola:'Zola', 'here-comes-the-guide':'Here Comes The Guide', tripleseat:'Tripleseat', 'i-do-society':'The I Do Society', 'public-calendar': 'Public calendar', agent: 'Agent', staff: 'Staff', direct: 'Direct', legacy:'Imported tour',
};

type Resource = { id:string; label:string };
type EventWindow = {
  id:string; label:string; start:string; finish:string; expiration:string | null; state:string;
  price_cents:number; deposit_cents:number | null; public_listing:boolean; resources:string[]; email:string | null;
};

export default async function Operations({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; q?:string; page?:string;tab?:string;filter?:string;from?:string;to?:string;side?:string;conversation?:string }> }) {
  const notice = await searchParams;
  const staff=await currentStaff();
  if (!staff) return <section className="content-width venue-tool">
    <h1>Horsehead operations</h1>
    <form action="/operations/login" method="post" className="venue-form">
      {notice.error && <p role="alert">{notice.error==='unavailable'?'Sign-in is temporarily unavailable. Please try again.':'Check your sign-in details.'}</p>}
      <label>Email<input name="email" autoComplete="username" type="email" required={process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS!=='true'} /></label><label>Password<input name="secret" type="password" autoComplete="current-password" required /></label>
      <button className="button button-dark">Sign in</button>{(productionDesk()||process.env.VERCEL_ENV==='preview')&&<a href="/operations/setup">Activate staff login</a>}
    </form>
  </section>;
  // A stalled query must not strand an authenticated owner on a blank page.
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([dashboard(staff,notice),new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('dashboard_timeout')),12000);
    })]);
  }catch(error){
    console.error('Operations data unavailable',error instanceof Error&&error.message==='dashboard_timeout'?'timeout':'query_or_render');
    return <section className="content-width venue-tool"><h1>Venue operations</h1>
      <p>Signed in as {staff.name} ({staff.role}).</p>
      <p role="alert">We could not load the calendar and inbox. Your sign-in worked. No records have been changed.</p>
      <p><a href="/operations">Retry dashboard</a></p>
      {staff.role==='owner'&&staff.email!=='bootstrap'&&<a href="/operations/integrations">Integration diagnostics</a>}
      <form action={staffLogout}><button>Sign out</button></form></section>;
  }finally{clearTimeout(timer);}
}
async function dashboard(staff:NonNullable<Awaited<ReturnType<typeof currentStaff>>>,notice:{error?:string;saved?:string;q?:string;page?:string;tab?:string;filter?:string;from?:string;to?:string;side?:string;conversation?:string}){
  const sql = database();
  const query=String(notice.q??'').trim().slice(0,120);
  const owner=staff.role==='owner'&&staff.email!=='bootstrap';
  const staffOnly=staff.role==='staff';
  const tabs:Record<string,string>={home:'Overview',search:'Search results',tours:'Tours',events:'Weddings & events',inquiries:'Inquiries',invoices:'Accounting',...(!staffOnly?{history:'Mail & contacts',results:'Reports'}:{}),...(owner?{tools:'Administration'}:{})};
  const requested=String(notice.tab|| (query?(staffOnly?'search':'history'):'home'));
  const tab=Object.hasOwn(tabs,requested)?requested:'home';
  const page=Math.max(1,Math.min(200,Math.trunc(Number(notice.page)||1)));
  const pattern='%'+query+'%';
  const [resources,windows,hours,tours,leads,sourceStats,bookedBy,days,facts,draft,failed] = await Promise.all([
    sql<Resource[]>`select id,label from venue_resources order by label`,
    sql<EventWindow[]>`select w.id,w.label,case when w.state='held' and w.expires_at<=now() then 'expired' else w.state end as state,w.price_cents,w.deposit_cents,w.public_listing,w.resources,l.email,
      to_char(w.starts_at at time zone 'America/Chicago','YYYY-MM-DD"T"HH24:MI') as start,
      to_char(w.ends_at at time zone 'America/Chicago','YYYY-MM-DD"T"HH24:MI') as finish,
      to_char(w.expires_at at time zone 'America/Chicago','YYYY-MM-DD"T"HH24:MI') as expiration
      from venue_event_windows w left join venue_leads l on l.id=w.lead_id
      where w.ends_at>now()-interval '30 days' order by w.starts_at limit 350`,
    sql<{id:string;weekday:number;start_time:string;end_time:string;duration_minutes:number;capacity:number}[]>`
      select * from venue_tour_hours order by weekday,start_time`,
    sql<{id:string;email:string;name:string;phone:string|null;notes:string|null;starts_at:Date;ends_at:Date;status:string;source:string}[]>`
      select t.id,t.starts_at,t.ends_at,t.status,t.source,l.email,l.name,c.phone,c.notes
      from venue_tours t join venue_leads l on l.id=t.lead_id left join pms_private.tour_contact_details c on c.tour_id=t.id
      where t.ends_at>now()-interval '60 days' order by t.starts_at limit 120`,
    sql<{id:string;name:string;email:string;first_source:string;stage:string;body:string;needs_review:boolean}[]>`
      select l.id,l.name,l.email,l.first_source,l.stage,coalesce(m.body,'') as body,
        coalesce(review.requested>coalesce(review.resolved,0),false) as needs_review
      from venue_leads l
      left join lateral (select body from venue_messages where lead_id=l.id order by received_at desc limit 1) m on true
      left join lateral (select max(id) filter (where kind='review_requested') as requested,
        max(id) filter (where kind in ('staff_contacted','staff_closed')) as resolved
        from venue_activity where lead_id=l.id) review on true
      where l.stage in ('inquiry','review','contacted') or review.requested>coalesce(review.resolved,0)
      order by needs_review desc,l.received_at desc limit 50`,
    sql<{first_source:string;leads:number;attended:number;paid:number;deposits:number}[]>`
      with visits as (select lead_id,bool_or(status='attended') as attended from venue_tours group by lead_id),
      paid as (select w.lead_id,sum(d.amount_cents)::integer as cents from venue_deposits d
        join venue_event_windows w on w.id=d.window_id group by w.lead_id)
      select l.first_source,count(*)::integer as leads,count(*) filter(where v.attended)::integer as attended,
        count(*) filter(where p.cents>0)::integer as paid,coalesce(sum(p.cents),0)::integer as deposits
      from venue_leads l left join visits v on v.lead_id=l.id left join paid p on p.lead_id=l.id group by l.first_source order by l.first_source`,
    sql<{source:string;scheduled:number;attended:number;canceled:number;no_show:number}[]>`
      select source,count(*)::integer as scheduled,count(*) filter(where status='attended')::integer as attended,
        count(*) filter(where status='canceled')::integer as canceled,count(*) filter(where status='no_show')::integer as no_show
      from venue_tours group by source order by source`,
    tab!=="tours"?[]:tourAvailability().catch(() => []),
    sql<{topic:string;answer:string;revision:number;source_url:string|null}[]>`select topic,answer,revision,source_url from venue_facts where enabled order by topic`,
    sql<{id:string;subject:string;text:string}[]>`select id,payload->>'subject' as subject,payload->>'text' as text
      from venue_activity where kind='draft_prepared' order by created_at desc limit 15`,
    sql<{id:string;kind:string;last_error:string}[]>`select id,kind,last_error from venue_jobs where status='failed' order by due_at limit 25`,
  ]);
  const [legacyCount,legacyLeads,legacyTours,calendarReview,conversation,health] = await Promise.all([
    sql<{n:number}[]>`select count(*)::int as n from venue_legacy_leads where ${query}='' or coalesce(name,'') ilike ${pattern} or coalesce(email,'') ilike ${pattern} or coalesce(phone_raw,'') ilike ${pattern}`,
    sql<{legacy_key:string;name:string|null;email:string|null;phone_raw:string|null;source_raw:string|null;stage_raw:string|null;inquiry_date:string|null;appointment_date:string|null;appointment_outcome_raw:string|null;email_is_marketplace_relay:boolean}[]>`
      select legacy_key,name,email,phone_raw,source_raw,stage_raw,inquiry_date::text,appointment_date::text,appointment_outcome_raw,email_is_marketplace_relay from venue_legacy_leads
      where ${query}='' or coalesce(name,'') ilike ${pattern} or coalesce(email,'') ilike ${pattern} or coalesce(phone_raw,'') ilike ${pattern}
      order by inquiry_date desc nulls last,legacy_key limit 50 offset ${(page-1)*50}`,
    sql<{legacy_key:string;name:string;email:string|null;starts_at:Date;ends_at:Date;status:string}[]>`select legacy_key,name,email,starts_at,ends_at,status from venue_legacy_tours where ends_at>now() order by starts_at limit 200`,
    sql<{tour_id:string;name:string;issue:string;starts_at:Date;observed_start:Date|null}[]>`select r.tour_id,l.name,r.issue,t.starts_at,r.observed_start from venue_calendar_review r join venue_tours t on t.id=r.tour_id join venue_leads l on l.id=t.lead_id where r.resolved_at is null and t.status in('scheduled','confirmed') order by t.starts_at limit 50`,
    sql<{id:string;name:string;channel:string;direction:string;status:string;body:string;created_at:Date}[]>`
      with threads as (
        select m.id::text as id,coalesce(nullif(l.name,''),l.email) as name,'Email' as channel,'Inbound' as direction,'received' as status,m.body,m.received_at as created_at,l.email as contact
         from venue_messages m join venue_leads l on l.id=m.lead_id
        union all select e.job_id::text,coalesce(nullif(l.name,''),e.recipient),'Email','Outbound',e.status,e.body,e.created_at,e.recipient from venue_email_deliveries e left join venue_leads l on l.id=e.lead_id
        union all select m.id::text,coalesce(nullif(l.name,''),m.phone),'SMS',m.direction,m.status,m.body,m.created_at,m.phone from venue_sms_messages m join venue_sms_contacts c on c.phone=m.phone left join venue_leads l on l.id=c.lead_id
      ) select id,name,channel,direction,status,body,created_at from threads
      where ${query}='' or name ilike ${pattern} or contact ilike ${pattern} or body ilike ${pattern} or status ilike ${pattern} or channel ilike ${pattern} order by created_at desc limit 100`,
    sql<{key:string;status:string;checked_at:Date}[]>`select * from venue_integration_health where key in ('outlook_intake','calendar_review') order by key`,
  ]);
  const activeRanges = new Set(windows.map(w => w.start.slice(0,10) + '/' + w.finish.slice(0,10)));
  const publishedWindows = upcomingPublishedWindows().filter(w => !activeRanges.has(w.start + '/' + w.end));
  const publishedYears = [...new Set(publishedWindows.map(w => w.start.slice(0,4)))];
  const previewOps=(productionDesk()||(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration'))&&staff.email!=='bootstrap';
  const captures=previewOps&&owner&&tab==='tools'?await sql`select source,count(*)::int as n from pms_private.outlook_capture group by source`:[];
  const [poll]=previewOps?await sql<{stamp:string;recent:boolean}[]>`
    select to_char(max(finished_at) at time zone 'America/Chicago','Mon DD, YYYY HH24:MI') stamp,
      max(finished_at)>now()-interval '35 minutes' recent
    from pms_private.outlook_run where origin='scheduler' and outcome='checked'
  `.catch(()=>[]):[];
  const awaiting = tours.filter(t => t.ends_at < new Date() && ['scheduled','confirmed'].includes(t.status)).length;
  return <div className={css.desk}>
    <h1>{tabs[tab]}</h1>
    {tab==='search'&&<><p>Matching “{query}”</p><div className={css.actions}><a href={'/operations/stays?status=all&ref='+encodeURIComponent(query)}>Lodging</a><a href={'?tab=invoices&filter=all&q='+encodeURIComponent(query)}>Invoices</a>{!staffOnly&&<a href={'?tab=history&q='+encodeURIComponent(query)}>Correspondence</a>}{owner&&<a href={'/operations/team?q='+encodeURIComponent(query)+'#contacts'}>Contact history</a>}</div></>}
    {tab==='tools'&&owner&&<div className={css.actions}><a href="/operations/channels">Calendar connections</a><a href="/operations/setup">Staff access</a><a href="/operations/rates">Cabin pricing review</a><a href="/operations/archive">Reservation history</a><a href="/operations/integrations">Integration diagnostics</a></div>}
    {tab==='events'&&<div className={css.actions}><a href={weddingInquiriesHref(staff.role)}>Wedding inquiries</a><a href="?tab=tours#book">Schedule a tour</a><a href="?tab=invoices#draft">Prepare invoice</a><a href="/operations/calendar">Check dates</a>{!staffOnly&&<><a href="/operations/calendar?view=week#wedding">Hold wedding dates</a><a href="/operations/availability">Allocate cabins</a><a href="/operations/windows">Date offers</a></>}</div>}
    {previewOps&&(!staffOnly||['home','events','search','invoices'].includes(tab))&&<LodgeDesk from={String(notice.from||'')} to={String(notice.to||'')} side={String(notice.side||'')} conversation={String(notice.conversation||'')} tab={tab} q={query} page={page} filter={String(notice.filter||'overdue')}/>}
    {notice.saved && <p role="status">Saved.</p>}
    {notice.error && <p role="alert">{notice.error==='mail'?'Outlook could not check this conversation. Review the business inbox.':notice.error==='duplicate'?'This draft already exists.':notice.error==='permission' ? 'You do not have access to change these settings.' : notice.error==='conflict' ? 'That time overlaps an existing booking or hold.' : 'Check the details and try again.'}</p>}
    {previewOps&&(tab==='tools'||(tab==='home'&&!poll?.recent))&&<aside style={{padding:'12px 16px',borderLeft:'4px solid '+(poll?.recent?'#31654c':'#a54222'),background:poll?.recent?'#eef6ef':'#fff4de'}} role={poll?.recent?'status':'alert'}>
      <strong>{poll?.recent?'Outlook checked recently':'Outlook check overdue or unavailable'}</strong>
      <p>Last successful scheduler check · {poll?.stamp?poll.stamp+' CT':'No verified run'} · Every 15 minutes</p>
      {!poll?.recent&&<p>Check the business mailbox directly for new inquiries before following up.</p>}
      {staff.role==='owner'&&<a href="/operations/integrations/outlook">Review Outlook connection</a>}
    </aside>}
    {tab==='tools'&&owner&&previewOps&&<details><summary>Wedding lead sources</summary>
      <p>VenueX capture and automatic replies were enabled for these sources on December 19. The lodge desk only watches selected Outlook folders. Counts show messages captured since monitoring began.</p>
      <table><thead><tr><th>Source</th><th>Outlook capture</th></tr></thead><tbody>
      {Object.entries({website:'Website form',weddingwire:'WeddingWire','the-knot':'The Knot',eventective:'Eventective','here-comes-the-guide':'Here Comes The Guide','i-do-society':'The I Do Society',zola:'Zola',tripleseat:'Tripleseat'}).map(([key,label])=><tr key={key}><td>{label}</td><td>{captures.find(c=>c.source===key)?.n??'Unverified'}</td></tr>)}
      </tbody></table><p>The I Do Society landing page uses a custom website subject in VenueX. Counts alone do not confirm delivery from the vendor.</p>
    </details>}
    {tab==='tools'&&owner&&<ReviewPanel search={query}/>}

    {tab==='tours'&&<section id="tours">
      {previewOps&&staff.role!=='staff'?<Agenda full/>:<h2>Tour schedule</h2>}
      {!!tours.length&&<><h3>Manage lodge tours</h3>
      <p>{awaiting === 1 ? '1 past tour needs an outcome.' : awaiting + ' past tours need an outcome.'}</p>
      <div className="venue-table"><table><thead><tr><th>Tour</th><th>Booked by</th><th>Status</th><th>Update</th></tr></thead>
        <tbody>{tours.map(t => <tr key={t.id}><td>{tourTime(t.starts_at)}<br />{t.name || t.email}{t.phone&&<p>{t.phone}</p>}{t.notes&&<details><summary>Notes</summary>{t.notes}</details>}</td><td>{sourceNames[t.source]}</td>
          <td>{t.ends_at < new Date() && ['scheduled','confirmed'].includes(t.status) ? 'Outcome due' : statuses[t.status]}</td>
          <td>{['scheduled','confirmed'].includes(t.status) && <form action={resolveTour} className="venue-inline">
            <input name="id" type="hidden" value={t.id} /><select name="status" aria-label="Tour status" defaultValue="">
              <option disabled value="">Select outcome</option><option value="confirmed">Confirmed</option><option value="canceled">Canceled</option>
              {t.ends_at < new Date() && <><option value="attended">Attended</option><option value="no_show">No-show</option></>}
            </select><button>Save</button>
          </form>}</td></tr>)}</tbody></table></div>
      </>}<details open className={css.editor} id="book"><summary>Book a tour for a lead</summary><form action={staffBookTour} className="venue-form">
        <input type="hidden" name="requestId" value={randomUUID()} />
        <label className={css.wide}>Tour time<select name="slot" required defaultValue=""><option value="" disabled>Choose a time</option>
          {days.map(d => <option key={d.starts_at.toISOString()} value={d.starts_at.toISOString()}>{tourTime(d.starts_at)}</option>)}
        </select></label><label>Name<input name="name" required maxLength={120}/></label><label>Email<input type="email" name="email" required /></label>
        <label>Phone number (optional)<input name="phone" type="tel" maxLength={40}/></label>
        <label className={css.wide}>Additional notes (staff only)<textarea name="notes" rows={2} maxLength={1000}/></label>
        <button className="button button-dark">Book tour</button>
      </form></details>
      {!staffOnly&&<details><summary>Set recurring tour hours</summary>
        <ul className="venue-windows">{hours.map(h => <li key={h.id}>
          <span>{weekdays[h.weekday]} · {h.start_time.slice(0,5)}–{h.end_time.slice(0,5)} · {h.duration_minutes} min · {h.capacity} per slot</span>
          <form action={removeTourHours}><input type="hidden" name="id" value={h.id} /><button>Remove hours</button></form>
        </li>)}</ul>
        <form action={saveTourHours} className="venue-form"><div className="venue-form-row">
          <label>Day<select name="weekday">{weekdays.map((d,i)=><option key={d} value={i}>{d}</option>)}</select></label>
          <label>Start (Central)<input type="time" name="start" required /></label><label>End (Central)<input type="time" name="end" required /></label>
          <label>Minutes per tour<input type="number" min={15} max={180} name="duration" defaultValue={60} required /></label><label>Appointments per slot<select name="capacity" defaultValue="2"><option>1</option><option>2</option></select></label>
        </div><button className="button button-dark">Save tour hours</button></form>
      </details>}
    </section>}

    {tab==='tools'&&<section id="calendar-review"><h2>Calendar reconciliation</h2>
      <p>Imported appointments reserve capacity until the matching Outlook event has been verified. They do not send confirmations or count as new tours.</p>
      {legacyTours.length>0 && <div className="venue-table"><table><thead><tr><th>Imported appointment</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>{legacyTours.map(t=><tr key={t.legacy_key}><td>{tourTime(t.starts_at)}<br/>{t.name}</td><td>{t.status}</td><td>
          {t.status==='pending'&&staff.role!=='staff'&&<form action={reconcileLegacyTour}><input type="hidden" name="key" value={t.legacy_key}/><button disabled={!calendarConfigured()}>Verify Outlook match</button></form>}
        </td></tr>)}</tbody></table></div>}
      {calendarReview.length>0&&<ul className="venue-windows">{calendarReview.map(r=><li key={r.tour_id}><strong>{r.name}: {r.issue.replaceAll('_',' ')}</strong><span>Recorded {tourTime(r.starts_at)}{r.observed_start?' · Outlook '+tourTime(r.observed_start):''}</span><span>Review in Outlook before changing this appointment.</span></li>)}</ul>}
      {!legacyTours.length&&!calendarReview.length&&<p>No imported tours or calendar discrepancies to review.</p>}
    </section>}
    {tab==='events'&&<section id="events"><h2>Event dates</h2>
      <p>Check the wedding ledger. Scott or the owner can place private venue holds and allocate linked cabin nights. Temporary local holds do not confirm a guest booking. Verify the signed agreement and deposit before confirming.</p>
      {windows.map(w => <details key={w.id}><summary>{w.label} · {w.start.replace('T',' ')} · {w.state} · {money.format(w.price_cents/100)}</summary>
        <p>{w.finish.replace("T"," ")} · {w.resources.map(id=>resources.find(r=>r.id===id)?.label??id).join(", ")}{w.expiration&&' · Hold expiry '+w.expiration.replace('T',' ')+' CT'}</p></details>)}
      {!windows.length && <p>No event windows entered yet.</p>}
      <details>
        <summary>Published windows to reconcile ({publishedWindows.length})</summary>
        <p>Captured from <a href={publishedCalendar.website}>Horsehead’s availability page</a> on {publishedCalendar.capturedOn}.
          Match these dates to the venue’s booking records before adding them to the active calendar.</p>
        {publishedYears.map(year => <details key={year}>
          <summary>{year}</summary>
          {publishedWindows.filter(w => w.start.startsWith(year)).map(w => <details key={w.start + w.end}>
            <summary>{w.start} to {w.end} · {money.format(w.priceCents/100)}</summary>
            {'otherVenueXDayTagCents' in w && <p>The VenueX snapshot has different price tags on at least one day in this window. The price above is from Horsehead’s website.</p>}
            <p>Reference only; verify against signed bookings and holds.</p>
          </details>)}
        </details>)}
      </details>
    </section>}

    {tab==='inquiries'&&<section id="inquiries"><a href={weddingInquiriesHref(staff.role)}>{staffOnly?'Review imported wedding inquiries →':'Review imported wedding inquiries and Outlook leads →'}</a><h2>Open lodge inquiries</h2>
      {leads.length ? leads.map(l => <details key={l.id}>
        <summary>{l.name || l.email} · {sourceNames[l.first_source] || l.first_source} · {l.needs_review || l.stage==='review' ? 'Needs review' : l.stage}</summary>
        <p className="venue-message">{l.body}</p><a href={'mailto:'+l.email}>{l.email}</a>
        {!staffOnly&&<form action={resolveLead} className="venue-inline"><input type="hidden" name="id" value={l.id} />
          <button name="stage" value="contacted">Mark contacted</button><button name="stage" value="closed">Close inquiry</button>
        </form>}</details>) : <p>No open inquiries.</p>}
      {!staffOnly&&!!draft.length && <details><summary>Replies prepared in preview mode</summary>
        {draft.map(d => <article key={d.id}><h3>{d.subject}</h3><p className="venue-message">{d.text}</p></article>)}
      </details>}
      {owner&&!coexistenceRequested()&&!!failed.length && <details open><summary>Automation failures</summary>{failed.map(j=><form key={j.id} action={retryJob} className="venue-inline">
        <input type="hidden" name="id" value={j.id} /><span>{j.kind} · {j.last_error}</span><button>Retry</button>
      </form>)}</details>}
    </section>}

    {tab==='history'&&<section id="history"><h2>History & conversations</h2>
      <form action="/operations#history" method="get" className="venue-inline"><input type="hidden" name="tab" value="history"/><label>Search name, email or phone<input name="q" defaultValue={query} maxLength={120}/></label><button>Search</button></form>
      <h3>Email and text messages</h3>
      <p>Messages recorded by this system. A provider submission is not proof of delivery or a booking.</p>
      {conversation.length?conversation.map(m=><details key={m.channel+':'+m.id}><summary>{m.name} · {m.channel} · {m.direction} · {m.status} · {tourTime(m.created_at)}</summary><p className="venue-message">{m.body}</p></details>):<p>No matching messages recorded.</p>}
      <h3>Historical VenueX records ({legacyCount[0]?.n??0})</h3>
      <p>Read-only imported history. No historical follow-ups are restarted and “booked date” is not considered a verified reservation or payment.</p>
      <div className="venue-table"><table><thead><tr><th>Contact</th><th>Original source and stage</th><th>Inquiry / appointment</th></tr></thead><tbody>
        {legacyLeads.map(l=><tr key={l.legacy_key}><td>{l.name||'Unnamed guest'}<br/>{l.email||'No email'}{l.email_is_marketplace_relay?' (marketplace relay)':''}<br/>{l.phone_raw||''}</td><td>{l.source_raw||'Unknown'}<br/>{l.stage_raw||'Unknown'}</td><td>{l.inquiry_date||'Unknown'}<br/>{l.appointment_date||''} {l.appointment_outcome_raw||''}</td></tr>)}
      </tbody></table></div>
      <p>Page {page} of {Math.max(1,Math.ceil((legacyCount[0]?.n??0)/50))} {page>1&&<a href={'/operations?tab=history&q='+encodeURIComponent(query)+'&page='+(page-1)+'#history'}>Previous</a>} {' '} {page*50<(legacyCount[0]?.n??0)&&<a href={'/operations?tab=history&q='+encodeURIComponent(query)+'&page='+(page+1)+'#history'}>Next</a>}</p>
    </section>}
    {tab==='tools'&&<section id="connections"><h2>Connections</h2>
      {staff.role==='owner'&&staff.email!=='bootstrap'&&<p><a className="button" href="/operations/integrations">Integration diagnostics</a></p>}
       <ul className="venue-windows"><li>Outlook: {graphConfigured()?'Credentials configured; verify mailbox access':'Not authorized yet'}</li><li>Calendar: {calendarConfigured()?'Calendar specified; verify live synchronization':'Not authorized yet'}</li><li>SMS: {smsLive()?'Live mode':smsConfigured()?'Configured but sending disabled':'Not connected'}</li><li>GA4: {process.env.NEXT_PUBLIC_HORSEHEAD_GA4_ENABLED==='true'&&process.env.NEXT_PUBLIC_HORSEHEAD_GA4_MEASUREMENT_ID?'Configured; verify existing property and events':'Disabled pending owner approval'}</li><li>Outbound email: {process.env.HORSEHEAD_SEND_MODE==='live'?'Live mode':'Shadow mode (no delivery)'}</li></ul>
      {health.length>0&&<ul className="venue-windows">{health.map(h=><li key={h.key}>{h.key.replaceAll('_',' ')} · {h.status} · {tourTime(h.checked_at)}</li>)}</ul>}
    </section>}
    {tab==='results'&&<section id="results"><h2>Lead performance</h2><h3>By first lead source</h3>
      <div className="venue-table"><table><thead><tr><th>First recorded source</th><th>Unique leads</th><th>Attended a tour</th><th>Paid a deposit</th><th>Deposits recorded</th></tr></thead>
        <tbody>{sourceStats.map(s=><tr key={s.first_source}><td>{sourceNames[s.first_source] || s.first_source}</td>
          <td>{s.leads}</td><td>{s.attended}</td><td>{s.paid}</td><td>{money.format(s.deposits/100)}</td></tr>)}</tbody></table></div>
      <h3>By who booked the tour</h3>
      <div className="venue-table"><table><thead><tr><th>Booked by</th><th>Ever scheduled</th><th>Attended</th><th>Canceled</th><th>No-show</th></tr></thead>
        <tbody>{bookedBy.map(s=><tr key={s.source}><td>{sourceNames[s.source]}</td><td>{s.scheduled}</td>
          <td>{s.attended}</td><td>{s.canceled}</td><td>{s.no_show}</td></tr>)}</tbody></table></div>
    </section>}

    {tab==='tools'&&<section id="answers"><h2>Approved agent answers</h2>
      <ul className="venue-windows">{facts.map(f=><li key={f.topic}><strong>{f.topic} · revision {f.revision}</strong><span>{f.answer}</span>{f.source_url && <a href={f.source_url}>Published source</a>}</li>)}</ul>
      <form action={approveFact} className="venue-form">
        <label>Topic<select name="topic">{['general','tours','availability','pricing','lodging','capacity','policies'].map(t=><option key={t}>{t}</option>)}</select></label>
        <label>Approved answer<textarea name="answer" maxLength={1200} rows={4} required /></label>
        <button className="button button-dark">Approve answer</button>
      </form>
    </section>}
  </div>;
}

