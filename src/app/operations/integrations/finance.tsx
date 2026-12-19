import {database} from '@/lib/venue/db';
import {financeTest} from './actions';
const usd=(n:number)=>Number.isSafeInteger(n)?(n/100).toLocaleString('en-US',{style:'currency',currency:'USD'}):'Unknown';
export async function Finance(){
 const rows=await database()`select key,data,checked_at,failure,attempted_at from pms_private.finance_check order by key`.catch(()=>[]);
 const job=rows.find(r=>r.key==='worker');
 if(!job)return null;
 return <section><h2>Sandbox reconciliation</h2>
 <p>Automatic checks every 10 minutes · Last completed scan {job.checked_at?.toISOString()??'pending'} · {job.failure?'Check failed or incomplete':job.data.status??'Waiting for setup'}</p>
 {job.checked_at&&Date.now()-Number(job.checked_at)>25*60000&&<strong>Results are stale. Check the schedule.</strong>}
 {rows.filter(r=>r.key!=='worker').map(({key,data:d,failure,checked_at})=><div key={key}>
 <h3>{d.label??'Test record'}</h3>
 <p>{failure?'Read failed. Last known result shown. ':''}{d.status} · {checked_at?.toISOString()}</p>
 {d.gross!=null&&<p>Gross {usd(d.gross)} · Refunded {usd(d.refunded)} · Fees {usd(d.fee)} · Stripe balance {d.balance} · Net before disputes {usd(d.net)}</p>}
 {d.delivery&&<p>{d.delivery}</p>}
 {d.books&&<p>QuickBooks {d.books}</p>}
 {d.dispute&&<p>Dispute {d.dispute.replaceAll('_',' ')} {d.due&&d.dispute==='needs_response'?('· Due '+d.due):''} · {usd(d.disputedAmount)} · Balance impact {usd(d.impact)}</p>}
 {d.breakdown&&<p>Batch entries · {d.breakdown.map((v:{type:string,net:number})=>v.type+' '+usd(v.net)).join(' · ')} · Total {usd(d.batch)}</p>}
 {d.payout&&<p>Payout {usd(d.amount)} · {d.payout} · Expected arrival {d.arrival} · {d.match}</p>}
 </div>)}
 <p>All values are simulated. A payout status cannot verify a bank deposit. Disputes and differences require staff review.</p>
 <details><summary>Owner sandbox exercises</summary>
 <p>Use only in the Stripe and QuickBooks sandboxes. Each test starts once. Retries within an hour reuse its references. The dispute simulation uses the existing test charge.</p>
 {Object.entries({partial:'Test $5 paid invoice and $2 refund',payout:'Test $25 available balance and $1 payout',dispute:'Test $5 disputed charge',win:'Simulate winning the test dispute'}).map(([kind,label])=><form key={kind} action={financeTest}><input type="hidden" name="kind" value={kind}/><button className="button">{label}</button></form>)}
 </details></section>;
}
