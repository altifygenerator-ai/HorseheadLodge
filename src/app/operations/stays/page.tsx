import {productionDesk} from '@/lib/venue/access';
import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {pinnedCalendarReadAllowed} from '@/lib/pms/calendar.mjs';
import css from './stays.module.css';

export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Reservation review',robots:{index:false,follow:false}};
const units:Record<string,string>={
 '164818':'Glamping 1','164819':'Waterfall 2','164820':'Main Lodge','164821':'Glamping 2',
 '164822':'Waterfall 1','178233':'Waterfall 3','420804':'Shop House','420807':'Enclave'
};
const usd=(n:string|null)=>n==null?'Unknown':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(n));
const iso=(d:Date)=>d.toISOString().slice(0,10);
const date=(s:string)=>new Date(s+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
type Stay={guest:string|null;reason:string|null;invoice:string|null;reservation_id:string;listing_id:string;arrival:string;departure:string;source_status:string;channel:string;currency:string;paid:string|null;remaining:string|null;gross:string|null;observed_on:string;group_ref:string|null;};
const active=(r:Stay)=>['new','modified'].includes(r.source_status);
const clashes=(a:Stay,b:Stay)=>a.reservation_id!==b.reservation_id&&a.listing_id===b.listing_id&&a.arrival<b.departure&&a.departure>b.arrival;
export default async function StayReview({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 const staff=await currentStaff();
 if(!staff||staff.email==='bootstrap'||(!productionDesk()&&!(pinnedCalendarReadAllowed()&&process.env.HORSEHEAD_SEND_MODE==='shadow'&&process.env.HORSEHEAD_SMS_MODE==='shadow'&&process.env.NEXT_PUBLIC_SITE_LIVE==='false'&&process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false')))redirect('/operations');
 const rows=await database()<Stay[]>`select d.*,g.guest,(select reason from pms_private.migration_payment_review x where x.reservation_id=d.reservation_id and resolved_at is null) reason,ref group_ref,'2026-12-18' observed_on,'USD' currency,(paid::numeric+remaining::numeric)::text gross from pms_private.desk_stays d left join pms_private.lodge_stay_guest g on g.stay_id=d.reservation_id left join pms_private.desk_groups on id=reservation_id order by arrival,listing_id,reservation_id`;
 if(!rows.length)return <section className="content-width venue-tool">No Hostaway snapshot available.</section>;
 const params=await searchParams;
 const scope=String(params.view||'all'),unit=String(params.unit||''),status=String(params.status||'stays');
 const day=String(params.day||'');
 const base=/^20\d\d-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))?day:rows[0].observed_on;
 const from=new Date(base+'T00:00:00Z');
 if(scope==='month')from.setUTCDate(1);
 const to=new Date(+from);
 if(scope==='month')to.setUTCMonth(to.getUTCMonth()+1);
 else to.setUTCDate(to.getUTCDate()+(scope==='week'?7:1));
 const stays=rows.filter(active);
 const overlap=(r:Stay)=>active(r)&&stays.some(b=>clashes(r,b));
 const siblings=(r:Stay)=>r.group_ref?stays.filter(b=>b.group_ref===r.group_ref&&b.reservation_id!==r.reservation_id):[];
 const ref=String(params.ref||"").trim().toLowerCase();
 const visible=rows.filter(r=>(!params.channel||params.channel===r.channel)&&(!params.payment||(params.payment==='unknown'?r.remaining==null:params.payment==='balance'?Number(r.remaining)>0:r.remaining!=null&&Number(r.remaining)===0))&&(!ref||r.reservation_id===ref||r.guest?.toLowerCase().includes(ref)||r.reason?.toLowerCase().includes("invoice #"+ref+" ")||r.invoice?.toLowerCase().includes("invoice #"+ref+" "))&&(!unit||unit===r.listing_id)&&(scope==='all'||(r.arrival<iso(to)&&r.departure>iso(from)))&&
 (status==='all'||(status==='other'?!active(r):status==='overlap'?overlap(r):status==='groups'?siblings(r).length>0:status==='direct'?active(r)&&r.channel==='direct':active(r))));
 const flagged=visible.filter(r=>active(r)&&r.reason);
 return <section className={'content-width venue-tool '+css.sheet}>


 <h1>Lodging reservations</h1>{staff.role!=='staff'&&<a href="/operations/availability">Pause rentals or block dates</a>}
 {!!flagged.length&&<details open={!!ref}><summary>{flagged.length} matching stays need review</summary>{flagged.map(r=><p role="alert" key={r.reservation_id}><strong>{units[r.listing_id]} · {r.arrival} to {r.departure} · {usd(r.remaining)} imported balance</strong> — {r.reason} <a href={'?ref='+r.reservation_id}>Review stay</a></p>)}</details>}
 <form className={css.filters} action="/operations/stays">
 <label>Guest, stay or invoice<input name="ref" defaultValue={ref}/></label><label>View<select name="view" defaultValue={scope}><option value="all">Entire export</option><option value="month">Month</option><option value="week">7 days</option><option value="day">Day</option></select></label>
 <label>From<input name="day" type="date" defaultValue={base}/></label>
 <label>Property<select name="unit" defaultValue={unit}><option value="">All properties</option>{Object.entries(units).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
 <label>Records<select name="status" defaultValue={status}><option value="stays">New & modified</option><option value="direct">Direct stays</option><option value="groups">Possible groups</option><option value="overlap">Overlaps</option><option value="other">Canceled & inquiries</option><option value="all">All statuses</option></select></label>
 <label>Channel<select name="channel" defaultValue={params.channel||''}><option value="">All channels</option>{Array.from(new Set(rows.map(r=>r.channel))).filter(Boolean).map(c=><option key={c} value={c}>{c==='airbnbOfficial'?'Airbnb':c}</option>)}</select></label>
 <label>Imported balance<select name="payment" defaultValue={params.payment||''}><option value="">Any</option><option value="balance">Outstanding</option><option value="zero">Zero balance</option><option value="unknown">Unknown</option></select></label>
 <button>Apply filters</button></form>
 <p>Snapshot taken {date(rows[0].observed_on)}. Source filter included arrivals or departures from Dec 17, 2026 through June 18, 2029. A blank day does not establish availability.</p>
 <div className={css.totals}>{[[stays.length,'New or modified'],[rows.length-stays.length,'Other records'],[stays.filter(overlap).length,'Overlapping stays'],[stays.filter(r=>r.channel==='direct'&&Number(r.remaining)>0).length,'Direct balances to verify']].map(([n,label])=><div key={label}><strong>{n}</strong>{label}</div>)}</div>
 <p>Compare direct balances with QuickBooks and contracts before requesting payment. Shared names and dates suggest a possible group only. Checkout is excluded from occupied nights.</p>
 <h2>{visible.length} matching records</h2>{!visible.length&&<a href="/operations/stays">Clear reservation filters</a>}
 {visible.map(r=><details open={!!ref} key={r.reservation_id} className={css.line} data-type={!active(r)?'other':overlap(r)?'conflict':r.channel}>
 <summary>{r.guest?r.guest+" · ":""}{date(r.arrival)} – {date(r.departure)} · {units[r.listing_id]||r.listing_id} · {r.channel==='airbnbOfficial'?'Airbnb':r.channel} · {r.source_status}{overlap(r)?' · Overlap':''}</summary>
 <p>{staff.role==='owner'&&<>Hostaway #{r.reservation_id} · </>} <a href={'/operations/calendar?view=day&day='+r.arrival}>Arrival calendar</a></p>
 {active(r)&&r.currency==='USD'&&<p>Paid plus remaining {usd(r.gross)} · Paid {usd(r.paid)} · Remaining {usd(r.remaining)}</p>}
 {active(r)&&r.channel==='direct'&&<p><strong>QuickBooks review</strong> · {r.invoice||'No unit and date match'}{r.invoice&&' · Verify customer and payment history. A shared invoice can cover several stays.'}</p>}
 {siblings(r).length>0&&<p>Possible related stays {siblings(r).map(b=>units[b.listing_id]).join(', ')}</p>}
 </details>)}
 </section>;
}

