import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentStaff } from '@/lib/venue/access';
import { database } from '@/lib/venue/db';
import { qboConfig } from '@/lib/pms/qbo-sandbox';
import { connectQboSandbox,runIntegrationChecks,reviewSandboxEvent } from './actions';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Integration diagnostics',robots:{index:false,follow:false}};
const labels:Record<string,string>={stripe_read_only:'Stripe read-only authentication',quickbooks_sandbox:'QuickBooks sandbox authorization',outlook_intake:'Outlook intake',calendar_review:'Outlook calendar comparison'};
const results:Record<string,string>={sandbox_connected:'Sandbox company authorized.',authorization_rejected:'Authorization rejected. Start a new connection.',authorization_failed:'Authorization failed. Review sandbox settings.',not_configured:'Sandbox configuration is incomplete.',checks_completed:'Read-only checks finished.',disabled:'Checks are disabled unless the required test mode is active.',shadow_reviewed:'Sandbox event evaluated. No reservation changed.',empty:'No pending events.',provider_read_failed:'Provider read failed. Event remains queued for review.',review_failed:'Unable to save the shadow review.'};
export default async function Integrations({searchParams}:{searchParams:Promise<{result?:string}>}) {
 const staff=await currentStaff();if(!staff||staff.role!=='owner'||staff.email==='bootstrap')redirect('/operations');
 const {result}=await searchParams;
 let health:{key:string;status:string;checked_at:Date}[]=[];let counts:{stripe:number;quickbooks:number}|undefined;let reviews:{provider:string;outcome:string;reason:string;verified_at:Date}[]=[];
 try{
  health=await database()<typeof health>`select key,status,checked_at from public.venue_integration_health order by key`;
  [counts]=await database()<NonNullable<typeof counts>[]>`select count(*) filter(where provider='stripe')::int as stripe,count(*) filter(where provider='quickbooks')::int as quickbooks from pms_private.webhook_inbox`;
  reviews=await database()<typeof reviews>`select provider,outcome,reason,verified_at from pms_private.shadow_payment_review order by verified_at desc limit 20`;
 }catch{/* Show unavailable rather than fabricated success. */}
 return <section className="content-width venue-tool"><Link href="/operations">Back to operations</Link><h1>Integration diagnostics</h1>
 <p>Shadow checks do not charge customers, create invoices, send messages or confirm reservations. A successful authentication check does not establish payment reconciliation.</p>
 {result&&results[result]&&<p role="status">{results[result]}</p>}
 <form action={runIntegrationChecks}><button className="button button-dark">Run read-only checks</button></form>
 <form action={connectQboSandbox}><button className="button" disabled={!qboConfig()}>Connect QuickBooks sandbox</button></form>
 <h2>Connection results</h2>
 <ul className="venue-windows">{Object.entries(labels).map(([key,label])=>{const check=health.find(h=>h.key===key);return <li key={key}><strong>{label}</strong><span>{check?check.status.replaceAll('_',' '):'Not tested'}</span>{check&&<span>{check.checked_at.toISOString()}</span>}</li>})}</ul>
 <h2>Signed webhook inbox</h2><p>{counts? 'Stripe: '+counts.stripe+' · QuickBooks: '+counts.quickbooks:'Database unavailable'}</p>
 <p>Webhook counts are receipts, not verified payments. Automatic confirmation is disabled.</p><form action={reviewSandboxEvent}><button className="button" disabled={process.env.HORSEHEAD_WEBHOOK_INGEST_MODE!=='sandbox'}>Review next sandbox event</button></form><h2>Shadow payment reviews</h2>{reviews.length?<ul className="venue-windows">{reviews.map((r,i)=><li key={i}><strong>{r.provider}: {r.outcome.replaceAll('_',' ')}</strong><span>{r.reason.replaceAll('_',' ')}</span><span>{r.verified_at.toISOString()}</span></li>)}</ul>:<p>No shadow payment reviews recorded.</p>}
 </section>;
}
