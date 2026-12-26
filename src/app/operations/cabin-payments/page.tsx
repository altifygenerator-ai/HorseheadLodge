import {currentStaff, productionDesk} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {notFound} from 'next/navigation';
import Link from 'next/link';
import css from '../desk.module.css';
export const dynamic='force-dynamic';
export const metadata={title:'Cabin payment review',robots:{index:false,follow:false},referrer:'no-referrer'};
type Row={reservation_id:string;unit_name:string;arrival:string|null;departure:string|null;expected_cents:string;checkout_state:string;booking_state:string;allocation_count:number;blocked_count:number;session_attached:boolean;checkout_deadline:Date;hold_until:Date|null;checked_at:Date|null;verified_cents:string|null;payment_checked_at:Date|null;disputed:boolean|null;reversed:boolean|null;delivery_reviews:number};
const money=(c:string)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(c)/100);
const dt=(v:Date|null)=>v?new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',dateStyle:'short',timeStyle:'short'}).format(v)+' CT':'Not recorded';
const state=(r:Row)=>r.checkout_state==='review'||r.delivery_reviews>0||r.checkout_state==='confirmed'&&r.booking_state!=='confirmed'?'Needs review':r.checkout_state==='created'&&!r.session_attached?'Awaiting session evidence':r.checkout_state==='session_open'||r.checkout_state==='not_paid'?'Awaiting payment evidence':r.checkout_state==='expired'?'Expired checkout':r.checkout_state==='confirmed'?'Confirmed':r.checkout_state;
export default async function CabinPaymentReview(){
 const actor=await currentStaff();
 const desk=productionDesk()||process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration';
 if(!desk||!actor||actor.email==='bootstrap'||!['owner','manager'].includes(actor.role))notFound();
 let rows:Row[],health:{unmatched_reviews:number;retrying_deliveries:number}|undefined;
 try{rows=await database()<Row[]>`select * from pms_private.native_cabin_review_list(${actor.email},${actor.session_version}::int)`;
 [health]=await database()<({unmatched_reviews:number;retrying_deliveries:number})[]>`select * from pms_private.native_cabin_review_summary(${actor.email},${actor.session_version}::int)`;}
 catch{return <section className={css.desk}><Link href="/operations?tab=invoices">Back to accounting</Link><h1>Cabin payment review</h1><p role="alert">Checkout review is unavailable. Do not assume payment or release dates.</p></section>;}
 return <section className={css.desk}><Link href="/operations?tab=invoices">Back to accounting</Link><h1>Cabin payment review</h1>
 <p>Read-only native checkout ledger. Sandbox checkout only; no live payment or refund action is available. Keep unresolved dates protected and verify payment evidence before any disposition.</p>
 {health&&<p role="status">{health.unmatched_reviews} unmatched delivery reviews · {health.retrying_deliveries} deliveries awaiting retry. Verify unmatched evidence in the authorized sandbox before any allocation decision.</p>}
 {!rows.length?<p>No native checkout records in this ledger.</p>:<><p>Up to 100 records, with exceptions and unfinished checkouts first. Amounts are recorded USD, not a bank settlement confirmation.</p><div className={css.scroll}><table><thead><tr><th>Cabin / reservation</th><th>Review status</th><th>Recorded amount</th><th>Inventory protection</th><th>Evidence</th></tr></thead><tbody>{rows.map(r=><tr key={r.reservation_id}><td><strong>{r.unit_name}</strong><br/>{r.arrival??'Date unavailable'} to {r.departure??'Date unavailable'}<br/><small>Reservation {r.reservation_id}</small></td><td><strong>{state(r)}</strong><br/>Ledger: {r.booking_state}<br/>{r.session_attached?'Session attached':'Session not attached'}</td><td>Expected {money(r.expected_cents)}<br/>Verified {r.verified_cents===null?'Not recorded':money(r.verified_cents)}{r.reversed&&<><br/>Refund / reversal evidence</>}{r.disputed&&<><br/>Dispute evidence</>}</td><td>{r.blocked_count} of {r.allocation_count} allocations blocked<br/>Checkout deadline: {dt(r.checkout_deadline)}<br/>Hold protection: {dt(r.hold_until)}</td><td>Last checkout check: {dt(r.checked_at)}<br/>Payment evidence: {dt(r.payment_checked_at)}<br/>{r.delivery_reviews} delivery reviews</td></tr>)}</tbody></table></div></>}
 </section>;
}
