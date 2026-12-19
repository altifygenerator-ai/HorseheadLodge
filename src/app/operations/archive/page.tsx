import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {previewShadowAllowed} from '@/lib/venue/outlook-shadow';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Reservation history',robots:{index:false,follow:false}};
export default async function Archive({searchParams}:{searchParams:Promise<{q?:string,filter?:string,page?:string}>}){
 const s=await currentStaff();
 if(s?.role!=='owner'||s.email==='bootstrap'||!previewShadowAllowed()||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')redirect('/operations');
 const p=await searchParams,q=String(p.q||'').trim().slice(0,90),f=String(p.filter||''),page=Math.max(1,Math.min(1000,parseInt(String(p.page))||1));
 const rows=await database()`select *,count(*) over() as n from pms_private.history_desk left join pms_private.archive_invoices using(id)
 where strpos(lower(concat_ws(' ',id,guest,unit,arrival,channel,evidence)),lower(${q}))>0
 and case ${f}::text when 'linked' then evidence is not null when 'discrepancy' then evidence like '%Balance review%' when 'review' then flag is not null or evidence is not null when 'refund' then flag like 'Review refund%' when 'unknown' then payment_status='Unknown' when 'paid' then payment_status='Paid' when 'direct' then channel='direct' and payment_status='Unpaid' else true end
 order by arrival desc,id limit 40 offset ${(page-1)*40}`;
 const link=(n:number)=>'?'+new URLSearchParams({q,filter:f,page:String(n)});
 const usd=(v:string|null)=>v==null?'—':'$'+Number(v).toFixed(2);
 return <section className="content-width venue-tool" style={{paddingBlock:48,overflowWrap:'anywhere'}}>
 <a href="/operations">← Operations</a> · <a href="/operations/stays">Current stays</a>
 <h1>Reservation history</h1><p>December 18, 2026 import · All channels · USD</p>
 <p>Amounts reflect Hostaway. Check QuickBooks and Stripe before collecting or refunding money. No automatic outreach.</p>
 <form><input name="q" aria-label="Search history" placeholder="Guest, stay, invoice or unit" defaultValue={q}/><select name="filter" aria-label="Payment filter" defaultValue={f}><option value="">All records</option><option value="review">Payment review</option><option value="linked">Invoice candidates</option><option value="discrepancy">Balance discrepancies</option><option value="refund">Cancellation with payment</option><option value="unknown">Unknown payment</option><option value="paid">Marked paid</option><option value="direct">Direct marked unpaid</option></select><button>Search</button></form>
 <h2>{rows[0]?.n||0} records</h2>
 {rows.map(r=><article key={r.id} style={{paddingBlock:16,borderTop:'1px solid #ccc'}}>
 <strong>{r.unit} · {r.arrival} to {r.departure}</strong><p>#{r.id} · {r.channel} · {r.status} · {r.guest}</p>
 <p>Total {usd(r.gross)} · Paid {usd(r.paid)} · Remaining {usd(r.remaining)} · {r.payment_status||'No payment status'}</p>
 {r.evidence&&<p><strong>Possible invoice match</strong> · {r.evidence}<br/>Whole invoice amounts can cover several stays. Verify before applying payments.</p>}
 {r.flag&&<mark>{r.flag}</mark>}
 {(r.email||r.phone)&&<details><summary>Archived contact</summary>{r.email} {r.phone}</details>}</article>)}
 {page>1&&<a href={link(page-1)}>Previous</a>} · Page {page} · {Number(rows[0]?.n)>page*40&&<a href={link(page+1)}>Next</a>}
 </section>
}