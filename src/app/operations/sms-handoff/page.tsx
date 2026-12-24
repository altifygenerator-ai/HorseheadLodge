import type {Metadata} from 'next';
import {notFound,redirect} from 'next/navigation';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {normalizePhone,resumeSmsHandoff,acknowledgeSmsHandoff} from '@/lib/venue/sms';
import {staffForwardConfig} from '@/lib/venue/sms-forward-policy.mjs';
import {uuidValid} from '@/lib/venue/operations';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Text message handoff',robots:{index:false,follow:false}};

async function authorized(){
 const actor=await currentStaff();
 if(!actor||actor.email==='bootstrap'||!['owner','manager'].includes(actor.role))notFound();
 return actor;
}
async function action(form:FormData){
 'use server';
 const actor=await authorized();
 const phone=normalizePhone(String(form.get('phone')||''));
 const latest=String(form.get('latest')||'');
 const operation=String(form.get('operation')||'');
 if(!phone||!uuidValid(latest)||!['resume','acknowledge'].includes(operation))redirect('/operations/sms-handoff?result=invalid');
 const ok=operation==='acknowledge'?await acknowledgeSmsHandoff(phone,latest,actor.email):
   form.get('reviewed')==='yes'&&await resumeSmsHandoff(phone,latest,actor.email);
 redirect('/operations/sms-handoff?result='+(!ok?'stale':operation==='resume'?'resumed':'acknowledged'));
}

export default async function SmsHandoff({searchParams}:{searchParams:Promise<{result?:string}>}){
 await authorized();
 const {result}=await searchParams;
 const sql=database();
 const installed=await sql`select to_regclass('pms_private.sms_handoff') is not null as ready`;
 if(!installed[0]?.ready)return <main className="content-width venue-tool" style={{paddingBlock:48}}><a href="/operations">← Team desk</a><h1>Guest text handoff</h1><p>SMS handoff is not installed. No messages are being activated.</p></main>;
 const rows=await sql`select h.phone,h.latest_message,h.opened_at,h.updated_at,h.resumed_at,
  c.lead_id,c.opt_in_at,c.opted_out_at,l.name,l.email,m.body,
  (select a.forward_state from pms_private.sms_handoff_alert a where a.message_id=h.latest_message) as forward_state,
  (select count(*)::int from pms_private.sms_handoff_alert a where a.phone=h.phone and a.acknowledged_at is null) as unread
  from pms_private.sms_handoff h join venue_sms_contacts c on c.phone=h.phone
  join venue_sms_messages m on m.id=h.latest_message left join venue_leads l on l.id=c.lead_id
  order by (h.resumed_at is null) desc,h.updated_at desc limit 100`;
 const [count]=await sql`select count(*)::int as pending from pms_private.sms_handoff_alert where acknowledged_at is null`;
 return <main className="content-width venue-tool" style={{paddingBlock:48,overflowWrap:'anywhere'}}>
  <a href="/operations">← Team desk</a><h1>Guest text handoff</h1>
  <p>Manager and owner review only. {count.pending} unacknowledged text alert(s). New guest texts are saved and pause both automated email and SMS for a linked lead. No automated text reply is sent.</p>
  <p><a href="/operations/sms-handoff">Refresh alerts</a> · Optional forward to Scott’s verified phone: <strong>{staffForwardConfig()?'configured; review submit state below.':'not configured; no forwarding enabled.'}</strong></p>
  {result&&<p role="status">{result==='resumed'?'Handoff closed; old queued messages will not restart. Consent and global delivery settings are unchanged.':result==='acknowledged'?'Alert acknowledged; automation remains paused.':'No change. Refresh and verify the latest message before acting.'}</p>}
  {!rows.length&&<p>No guest replies awaiting review.</p>}
  {rows.map(r=><details key={r.phone} open={!r.resumed_at}>
   <summary>{r.unread>0?'New alert · ':''}{r.name||'Unlinked number'} · {r.phone} · {r.resumed_at?'Closed':'Human handoff active'}</summary>
   <p>{r.email||'No verified email association'} · {r.opted_out_at?'SMS opted out':r.opt_in_at?'SMS consent recorded':'SMS consent not recorded'}</p>
   <p>Latest message: {new Date(r.updated_at).toLocaleString('en-US',{timeZone:'America/Chicago'})} Central</p>
   <p style={{whiteSpace:'pre-wrap'}}>{r.body}</p>{r.forward_state&&r.forward_state!=='pending'&&<p>Staff phone alert: {String(r.forward_state).replaceAll('_',' ')} (provider submission is not delivery confirmation).</p>}
   {!r.resumed_at&&<form action={action}>
    <input type="hidden" name="phone" value={r.phone}/><input type="hidden" name="latest" value={r.latest_message}/>
    <button name="operation" value="acknowledge">Acknowledge alert (keep paused)</button>
    <p><label><input type="checkbox" name="reviewed" value="yes"/> I reviewed the latest guest message and am ready to permit future eligible automation, subject to consent and existing global settings.</label></p>
    <button name="operation" value="resume">Close handoff / allow future eligible automation</button>
   </form>}
  </details>)}
 </main>;
}
