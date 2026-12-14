import { database } from '@/lib/venue/db';
import { stripeSandboxEnvelope, quickbooksSandboxEnvelope, WebhookError } from './webhook-envelope.mjs';

const MAX_BYTES=2*1024*1024;
async function readBody(request:Request):Promise<Buffer> {
  const reader=request.body?.getReader();
  if(!reader) throw new WebhookError(400);
  const chunks:Buffer[]=[];
  let total=0;
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done) break;
      total+=value.byteLength;
      if(total>MAX_BYTES){await reader.cancel();throw new WebhookError(413);}
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks,total);
}

export async function receiveSandboxWebhook(request:Request,provider:'stripe'|'quickbooks') {
  // Only test events, only in an explicitly enabled isolated sandbox.
  // Acknowledgement means stored, NOT reconciled, paid or booked.
  if(process.env.HORSEHEAD_WEBHOOK_INGEST_MODE!=='sandbox' ||
     process.env.NEXT_PUBLIC_SITE_LIVE!=='false'||process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE!=='false'||
     process.env.HORSEHEAD_SMS_MODE!=='shadow'||process.env.HORSEHEAD_SEND_MODE!=='shadow'||process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS!=='false') return new Response(null,{status:503});
  try {
    const raw=await readBody(request);
    const events=provider==='stripe'
      ? stripeSandboxEnvelope(raw,request.headers.get('stripe-signature')??'',process.env.STRIPE_WEBHOOK_SECRET??'',process.env.STRIPE_SANDBOX_ACCOUNT_ID??'')
      : quickbooksSandboxEnvelope(raw,request.headers.get('intuit-signature')??'',process.env.QUICKBOOKS_WEBHOOK_VERIFIER??'',process.env.QUICKBOOKS_SANDBOX_REALM_ID??'');
    if(events.length) await database().begin(async tx=>{
      for(const e of events) await tx`insert into pms_private.webhook_inbox(provider,account_id,event_id,event_type,entity_id)
        values(${e.provider},${e.account},${e.eventId},${e.eventType},${e.entityId}) on conflict(provider,account_id,event_id) do nothing`;
    });
    return new Response(null,{status:200});
  } catch(error) {
    if(error instanceof WebhookError) return new Response(null,{status:error.status});
    // Do not expose provider data or database details. Retry on unavailable storage.
    return new Response(null,{status:503});
  }
}
