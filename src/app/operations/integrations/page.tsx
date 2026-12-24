import {createHash as qboDigest, randomBytes as qboRandom} from 'node:crypto';
async function liveBooks(form:FormData){
 'use server';
 const owner=await currentStaff();
 if(!owner||owner.role!=='owner'||owner.email==='bootstrap')redirect('/operations');
 const task=form.get('task')==='verify'?'verify':'connect';
 const ticket=qboRandom(32).toString('hex');
 await database()`insert into pms_private.qbo_live_start(ticket_hash,actor,task) values(${qboDigest('sha256').update(ticket).digest('hex')},${owner.email},${task})`;
 redirect('https://jfvogwrrvvgzllnrxkgn.supabase.co/functions/v1/horsehead-books/start?ticket='+ticket);
}
async function internalDelivery(form:FormData){
 'use server';
 const staff=await currentStaff();
 if(staff?.role!=='owner'||staff.email==='bootstrap')redirect('/operations');
 const sql=database();
 const once=form.get('send')==='yes'?(await sql`insert into pms_private.lodge_delivery_once(id) values(true) on conflict do nothing returning id`).length>0:false;
 const outcome=await lodgeDeliveryCheck(once).catch(()=>'check_again');
 await sql`insert into venue_staff_audit(actor,action) values(${staff.email},${'Internal delivery '+outcome})`;
 redirect('/operations/integrations?result=draft&stage='+outcome);
}
import {lodgeDeliveryCheck,verifyEmptyDraft} from '@/lib/venue/graph';
async function probe(form:FormData){
 'use server';
 const staff=await currentStaff();
 if(staff?.role!=='owner'||staff.email==='bootstrap')redirect('/operations');
 const event=form.get('kind')==='calendar';
 const outcome=(event?'calendar_':'draft_')+await verifyEmptyDraft(event);
 await database()`insert into venue_staff_audit(actor,action) values(${staff.email},${'Outlook check '+outcome})`;
 redirect('/operations/integrations?result=draft&stage='+outcome);
}
import {Finance} from './finance';
import {previewChecks} from '@/lib/pms/preview-checks';
import {randomUUID} from 'node:crypto';
import {checkoutConfig} from '@/lib/pms/sandbox-checkout.mjs';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentStaff } from '@/lib/venue/access';
import { database } from '@/lib/venue/db';
import { qboConfig } from '@/lib/pms/qbo-sandbox';
import { recoverRun,testSplit,testBridge,routeStripe,connectQboSandbox,runIntegrationChecks,reviewSandboxEvent,createSandboxCheckout,checkSandboxCheckout } from './actions';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Integration diagnostics',robots:{index:false,follow:false}};
const labels:Record<string,string>={database_runtime:'Restricted database runtime connection',openai_read_only:'OpenAI read-only authentication',concierge_synthetic_readiness_v1:'Concierge prelaunch synthetic classifier',stripe_webhook_transport:'Stripe signed synthetic transport',quickbooks_webhook_transport:'QuickBooks signed synthetic transport',stripe_read_only:'Stripe read-only authentication',quickbooks_sandbox:'QuickBooks sandbox authorization',quickbooks_sample:'QuickBooks sample invoice and payment (read only)',outlook_intake:'Outlook intake',calendar_review:'Outlook calendar comparison'};
const results:Record<string,string>={test_submitted:'Sandbox exercise submitted. Check the next scan for results.',finance_review:'Sandbox exercise requires review.',recovery_review:'Recovery needs review. No booking changed.',stripe_recovered:'Stripe payment matched event history. Webhook status is unchanged.',books_recovered:'Stripe history and QuickBooks records agree. Webhook status is unchanged.',refund_verified:'Stripe verified a full $1 test refund. Remaining payment amount is zero.',split_verified:'Sandbox split payment verified. Both payments total $10 with zero balance.',bridge_review:'Accounting test needs review. No settlement confirmed.',bridge_busy:'Another verification is running or the account changed.',receipt_required:'A matching signed Stripe payment is required.',bridge_reconciled:'Sandbox invoice and payment matched. Bank settlement is unverified.',destination_failed:'Stripe endpoint management unavailable.',destination_review:'Check the existing sandbox destination in Stripe.',destination_updated:'Stripe sandbox destination verified.',already_handled:'Another request already reviewed this event.',sandbox_connected:'Sandbox company authorized.',authorization_rejected:'Authorization rejected. Start a new connection.',authorization_failed:'Authorization failed. Review sandbox settings.',not_configured:'Sandbox configuration is incomplete.',checks_completed:'Read-only checks finished.',disabled:'Checks are disabled unless the required test mode is active.',shadow_reviewed:'Sandbox event evaluated. No reservation changed.',empty:'No pending events.',provider_read_failed:'Provider read failed. Event remains queued for review.',review_failed:'Unable to save the shadow review.',checkout_returned:'Returned from Stripe. Verify the payment and signed event below.',checkout_canceled:'Test checkout was canceled. No booking was made.',checkout_checked:'Test result updated from Stripe and the signed event inbox.',checkout_start_failed:'Test checkout could not start. Check configuration or retry the same run.',checkout_check_failed:'Could not verify this checkout. Check the sandbox connection.'};
export default async function Integrations({searchParams}:{searchParams:Promise<{result?:string;stage?:string}>}) {
 const {result,stage}=await searchParams;
 const staff=await currentStaff();
 // A cross-site redirect may omit the Strict staff cookie. Render only a
 // neutral link, then recheck identity on the new same-site navigation.
 if(!staff&&typeof result==='string'&&['checkout_returned','checkout_canceled','authorization_failed','authorization_rejected','sandbox_connected'].includes(result)){
  return <section className="content-width venue-tool">
   <h1>Return to Horsehead</h1>
   <p>Continue to check the result in your dashboard. You may need to sign in again.</p>
   <a className="button button-dark" href="/operations/integrations">Continue to diagnostics</a>
  </section>;
 }
 if(!staff||staff.role!=='owner'||staff.email==='bootstrap')redirect('/operations');
 const liveReviews=await database()<{kind:string;dt:string;amount:string;display:string;ref:string;receipt:string|null;docs:string|null;reason:string}[]>`select kind,dt::text,amount,display,ref,receipt,docs,reason from pms_private.books_review order by dt desc,ref`;
 const [sync]=await database()<{last_sync:Date|null;verified:boolean}[]>`select * from pms_private.books_run_status`;
 const [books]=await database()<{invoices:string;tied:string;outstanding:string;deposits:string;applied:string;payments:string;unallocated:string;unapplied:string;refunds:string;refund_total:string;tested:Date|null;changes:{doc:string;old:number|null;balance:number;total:number;paid:number;deposit:number}[]|null}[]>`select * from pms_private.qbo_owner_summary`;
 const dollars=(v:number|string)=>Number(v).toLocaleString('en-US',{style:'currency',currency:'USD'});
 const [liveCheck]=await database()<{matched:number;differences:number;checked_at:Date}[]>`select matched,differences,checked_at from pms_private.qbo_live_checks order by checked_at desc limit 1`;
 const settings=previewChecks();

 let health:{key:string;status:string;checked_at:Date}[]=[];let counts:{stripe:number;quickbooks:number}|undefined;let reviews:{provider:string;outcome:string;reason:string;verified_at:Date}[]=[];
 let runs:{stripe_history_at:Date|null;books_read_at:Date|null;refund_started_at:Date|null;refund_verified_at:Date|null;id:string;session_id:string|null;outcome:string;reason:string;created_at:Date;checked_at:Date|null}[]=[];
 let bridges:{split_verified_at:Date|null;run_id:string;state:string;gross_cents:number;fee_cents:number|null;invoice_seen:boolean;payment_seen:boolean;checked_at:Date|null}[]=[];
 const checkoutReady=process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS==='false'&&Boolean(checkoutConfig(process.env));
 try{
  health=await database()<typeof health>`select key,status,checked_at from public.venue_integration_health order by key`;
  [counts]=await database()<NonNullable<typeof counts>[]>`select count(*) filter(where provider='stripe')::int as stripe,count(*) filter(where provider='quickbooks')::int as quickbooks from pms_private.webhook_inbox`;
  reviews=await database()<typeof reviews>`select provider,outcome,reason,verified_at from pms_private.shadow_payment_review order by verified_at desc limit 20`;
  runs=await database()<typeof runs>`select stripe_history_at,books_read_at,refund_started_at,refund_verified_at,id,session_id,outcome,reason,created_at,checked_at from pms_private.sandbox_checkout_run where staff_email=${staff.email} order by created_at desc limit 10`;
  if(runs.length)bridges=await database()<typeof bridges>`
   select b.split_verified_at,b.run_id,b.state,b.gross_cents,b.fee_cents,b.checked_at,
    exists(select 1 from pms_private.webhook_inbox i where i.provider='quickbooks' and i.account_id=b.realm_id
      and i.entity_id=b.invoice_id and lower(i.event_type) like 'qbo.invoice.%') invoice_seen,
    exists(select 1 from pms_private.webhook_inbox i where i.provider='quickbooks' and i.account_id=b.realm_id
      and i.entity_id=b.payment_id and lower(i.event_type) like 'qbo.payment.%') payment_seen
   from pms_private.sandbox_bridge b join pms_private.sandbox_checkout_run r on r.id=b.run_id
   where r.staff_email=${staff.email} and r.account_id=b.account_id and r.payment_intent_id=b.intent_id
   order by r.created_at desc limit 10`;
 }catch{/* Show unavailable rather than fabricated success. */}
 return <section className="content-width venue-tool"><Link href="/operations">Back to operations</Link><h1>Integration diagnostics</h1><form action={internalDelivery}><button name="send" value="yes" className="button">Send one internal Outlook test</button> <button className="button" name="send" value="no">Check Inbox and Sent Items</button></form>
 <section><h2>QuickBooks Online · Horsehead</h2>
 <p>Check live invoices and payments. This check won’t send invoices or change balances.</p>
 {liveCheck&&<p>Last comparison {new Date(liveCheck.checked_at).toLocaleString('en-US',{timeZone:'America/Chicago'})} CT · {liveCheck.matched} unchanged · {liveCheck.differences} differences from import</p>}
 {books&&Number(books.invoices)>0&&<>
 <p><strong>{books.tied} of {books.invoices} balances reconciled</strong> · {dollars(books.outstanding)} outstanding</p>
 <p>{books.payments} payments · {dollars(books.applied)} applied · {dollars(books.deposits)} in direct deposits</p>
 <p>{books.unallocated} payments have {dollars(books.unapplied)} unapplied. Check these before contacting guests. Refund receipts are tracked separately ({books.refunds} totaling {dollars(books.refund_total)}).</p>
 {books.changes?.length?<details><summary>Changes since import</summary>
 <div style={{overflowX:'auto'}}><table><thead><tr><th>Invoice</th><th>Imported balance</th><th>Live total</th><th>Paid incl. deposits</th><th>Live balance</th></tr></thead><tbody>
 {books.changes.map(row=><tr key={row.doc}><td>{row.doc}</td><td>{row.old===null?'New':dollars(row.old)}</td><td>{dollars(row.total)}</td><td>{dollars(row.paid+row.deposit)}</td><td>{dollars(row.balance)}</td></tr>)}
 </tbody></table></div></details>:null}
 <p>{sync?.last_sync?('Last automatic comparison '+new Date(sync.last_sync).toLocaleString('en-US',{timeZone:'America/Chicago'})+' CT'):'Awaiting first automatic comparison'}{sync?.last_sync&&Date.now()-new Date(sync.last_sync).getTime()>45*60000?' · Overdue. Run a comparison now.':''}</p>
 {sync?.verified&&<p>Live $0 invoice check passed. QuickBooks reported creation and update.</p>}
 {['Payment','RefundReceipt'].map(k=>{
 const items=liveReviews.filter(x=>x.kind===k);
 return <details key={k}><summary>{k==='Payment'?'Unapplied payments':'Refund receipts'} ({items.length})</summary>
 <p>Invoice numbers are references for review. No amounts are applied here.</p>
 <div style={{overflowX:'auto'}}><table><thead><tr><th>Date</th><th>Customer</th><th>{k==='Payment'?'Unapplied':'Refund'}</th><th>Invoice</th><th>Evidence</th></tr></thead><tbody>
 {items.map(x=><tr key={x.ref}><td>{x.dt}</td><td><a href={'https://qbo.intuit.com/app/'+(k==='Payment'?'recvpayment':'refundreceipt')+'?txnId='+encodeURIComponent(x.ref)} target="_blank" rel="noreferrer">{x.display||'Open record'}{x.receipt?' #'+x.receipt:''}</a></td><td>{dollars(x.amount)}</td><td>{x.docs||'—'}</td><td>{x.reason}</td></tr>)}
 </tbody></table></div></details>})}
 </>}
 <form action={liveBooks}><button name="task" value="connect" className="button">Connect live QuickBooks</button> <button name="task" value="verify" className="button">Compare live invoices</button></form></section>
 <details><summary>Staff authentication and email configuration</summary>
 <p>Current deployment only. Presence does not verify authorization, domain records or delivery.</p>
 {Object.entries({'Supabase URL':process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL,'Supabase public key':process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||process.env.SUPABASE_ANON_KEY,'Supabase admin key':process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY,'Resend API':process.env.RESEND_API_KEY||process.env.HORSEHEAD_RESEND_API_KEY,'Resend sender':process.env.RESEND_FROM||process.env.HORSEHEAD_RESEND_FROM,'Resend webhook':process.env.RESEND_WEBHOOK_SECRET||process.env.HORSEHEAD_RESEND_WEBHOOK_SECRET}).map(([k,v])=><p key={k}>{k} · {v?'Present':'Missing'}</p>)}
 </details>
 <form action={probe}><button className="button">Check Outlook draft write</button><p>Creates, reads and removes one recipient-free test draft in the lodge mailbox. Nothing is sent.</p></form>
 <form action={probe}><button name="kind" value="calendar" className="button">Check Outlook calendar write</button><p>Creates and removes a one-minute event in January 2020 marked free, with no reminders or guests.</p></form>
 {result==='draft'&&<p role="status">Outlook check · {stage}</p>}
 <p>Read-only connection checks do not charge customers, create invoices, send messages or confirm reservations. Signed synthetic transport probes use unsupported event types and must not create inbox records. They test endpoint reachability and signature rejection, not actual provider delivery or payment reconciliation.</p>
 {result&&Object.hasOwn(results,result)&&<p role="status">{results[result]}</p>}
 {(result==='checkout_start_failed'||result==='finance_review')&&typeof stage==='string'&&/^[a-z0-9_]{1,100}$/.test(stage)&&<p>Checkout diagnostic · {stage.replaceAll('_',' ')}</p>}
 <form action={runIntegrationChecks}><button className="button button-dark">Run connection and signed transport checks</button></form>
 <p><a href="/operations/integrations/outlook">Discover Outlook folders, calendars and verify mailbox scope</a></p>
 <form action={connectQboSandbox}><button className="button" disabled={!qboConfig()}>Connect QuickBooks sandbox</button></form>
 <form action={routeStripe}><button className="button">Route existing Stripe sandbox webhook</button></form>
 <Finance/><h2>Stripe test checkout</h2>
 <p>Creates a $1.00 simulated payment in the explicitly configured sandbox only. No guest records, cabin holds, production charges or customer messages are created. Enter Stripe test card details only.</p>
 <form action={createSandboxCheckout}><input type="hidden" name="runId" value={randomUUID()}/><button className="button button-dark" disabled={!checkoutReady}>Start $1 sandbox checkout</button></form>
 {!checkoutReady&&<p>Sandbox checkout is disabled until the test account, webhook and staging safety switches are configured.</p>}
 {runs.length>0&&<ul className="venue-windows">{runs.map(run=><li key={run.id}><strong>{run.outcome.replaceAll('_',' ')}</strong><span>{run.reason.replaceAll('_',' ')}</span><span>{run.created_at.toISOString()}</span>{run.checked_at&&<span>Checked {run.checked_at.toISOString()}</span>}
 {bridges.filter(b=>b.run_id===run.id).map(b=><div key={b.run_id}>
 <strong>{b.state==='bridge_reconciled'?'QuickBooks sandbox invoice paid in full':'Accounting test needs review'}</strong>
 {b.checked_at&&<span>Last checked {b.checked_at.toISOString()}</span>}
 <p>Stripe gross ${(b.gross_cents/100).toFixed(2)}{b.fee_cents===null?' · Fee unavailable':<> · Fee ${(b.fee_cents/100).toFixed(2)} · Net ${((b.gross_cents-b.fee_cents)/100).toFixed(2)}</>}</p>
 <p>QuickBooks webhooks · Invoice {b.invoice_seen?'received':'pending'} · Payment {b.payment_seen?'received':'pending'}</p>
 <p>Bank settlement is unverified. The fee has no separate expense entry.</p>
 {b.state==='bridge_reconciled'&&<form action={testSplit}><input type="hidden" name="runId" value={run.id}/><p>{b.split_verified_at?'Split payment verified. Recheck the same records.':'Separate QuickBooks test invoice for $10 with a $4 deposit and $6 final payment. No Stripe charge.'}</p><button className="button">Test split payment</button></form>}
 </div>)}
 {run.outcome==='verified'&&<form action={testBridge}><input type="hidden" name="runId" value={run.id}/><p>Creates a synthetic QuickBooks sandbox customer, $1 invoice and payment once. Repeats check the same records. No email or booking.</p><button className="button">Test $1 accounting bridge</button></form>}
 {run.stripe_history_at&&<span>Stripe event history matched {run.stripe_history_at.toISOString()}</span>}
 {run.books_read_at&&<span>QuickBooks invoice and payment matched by API {run.books_read_at.toISOString()}</span>}
 {!run.refund_started_at&&['verified','paid_waiting_webhook'].includes(run.outcome)&&<form action={recoverRun}><input type="hidden" name="runId" value={run.id}/><button className="button">Check provider history</button></form>}
 {run.stripe_history_at&&(run.outcome==='paid_waiting_webhook'||run.refund_started_at)&&<form action={recoverRun}><input type="hidden" name="runId" value={run.id}/><input type="hidden" name="operation" value="refund"/><button className="button">{run.refund_verified_at?'Recheck test refund':run.refund_started_at?'Resume sandbox refund':'Refund unmatched $1 test payment'}</button></form>}
 {run.refund_started_at?<span>{run.refund_verified_at?'Full test refund verified.':'Refund under review.'} Accounting disabled for this test.</span>:run.session_id?<form action={checkSandboxCheckout}><input type="hidden" name="runId" value={run.id}/><button className="button" disabled={!checkoutReady}>Verify payment and webhook</button></form>:<form action={createSandboxCheckout}><input type="hidden" name="runId" value={run.id}/><button className="button" disabled={!checkoutReady||Date.now()-+run.created_at>3600000}>Retry same test run</button></form>}</li>)}</ul>}
 <details><summary>Preview configuration · {settings.filter(s=>s.status!=='Configured').length} to review</summary>
 <p>These checks cover presence, format and deployment settings. Only a provider response verifies access. Model generation is off on previews.</p>
 <ul style={{overflowWrap:'anywhere'}}>{settings.map(s=><li key={s.key}>{s.key} — {s.status}</li>)}</ul></details>
 <h2>Connection results</h2>
 <p>Authentication and delivery are checked separately. A signed delivery still needs a matching transaction. Check the individual sandbox run for accounting results. Bank settlement remains unverified.</p>
 <ul className="venue-windows">{Object.entries(labels).map(([key,label])=>{const check=health.find(h=>h.key===key);return <li key={key}><strong>{label}</strong><span>{check?check.status.replaceAll('_',' '):'Not tested'}</span>{check&&<span>{check.checked_at.toISOString()}</span>}</li>})}</ul>
 <h2>Signed webhook inbox</h2><p>{counts? 'Stripe: '+counts.stripe+' · QuickBooks: '+counts.quickbooks:'Database unavailable'}</p>
 <p>Webhook counts are receipts, not verified payments. Automatic confirmation is disabled.</p><form action={reviewSandboxEvent}><button className="button" disabled={process.env.HORSEHEAD_WEBHOOK_INGEST_MODE!=='sandbox'}>Review next sandbox event</button></form><h2>Shadow payment reviews</h2>{reviews.length?<ul className="venue-windows">{reviews.map((r,i)=><li key={i}><strong>{r.provider}: {r.outcome.replaceAll('_',' ')}</strong><span>{r.reason.replaceAll('_',' ')}</span><span>{r.verified_at.toISOString()}</span></li>)}</ul>:<p>No shadow payment reviews recorded.</p>}
 </section>;
}


