import postgres from 'npm:postgres@3.4.7';
import {Buffer} from 'node:buffer';
import {stripeSandboxEnvelope,quickbooksSandboxEnvelope,WebhookError} from '../../../src/lib/pms/webhook-envelope.mjs';
const sql=postgres(Deno.env.get('SUPABASE_DB_URL'),{prepare:false,max:1,connect_timeout:4,idle_timeout:5});
const reply=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
Deno.serve(async req=>{
 const path=new URL(req.url).pathname;
 const match=/^\/(?:functions\/v1\/)?horsehead-sandbox\/(stripe|quickbooks)$/.exec(path);
 if(!match)return reply(404);
 if(req.method!=='POST')return reply(405);
 const stripe=match[1]==='stripe';
 const sig=req.headers.get(stripe?'stripe-signature':'intuit-signature');
 if(!sig||sig.length>2048||!(stripe?/^t=\d+,/:/^[A-Za-z0-9+/]{43}=$/).test(sig))return reply(401);
 try{
  const reader=req.body?.getReader(); if(!reader)return reply(400);
  const chunks=[];let n=0;
  while(true){
   const {value,done}=await reader.read();if(done)break;
   n+=value.byteLength;if(n>2097152){await reader.cancel();return reply(413);}
   chunks.push(value);
  }
  const raw=Buffer.concat(chunks,n);
  const [row]=await sql`select decrypted_secret from vault.decrypted_secrets where name='horsehead_sandbox_hooks_v1'`;
  if(!row)return reply(503);
  const cfg=JSON.parse(row.decrypted_secret);
  const events=stripe?stripeSandboxEnvelope(raw,sig,cfg.stripe,cfg.account):quickbooksSandboxEnvelope(raw,sig,cfg.quickbooks,cfg.realm);
  if(events.length){
   const items=events.map(e=>({provider:e.provider,account_id:e.account,event_id:e.eventId,event_type:e.eventType,entity_id:e.entityId}));
   await sql`insert into pms_private.webhook_inbox(provider,account_id,event_id,event_type,entity_id)
    select * from jsonb_to_recordset(${JSON.stringify(items)}::text::jsonb)
    as e(provider text,account_id text,event_id text,event_type text,entity_id text)
    on conflict(provider,account_id,event_id) do nothing`;
  }
  return reply(200);
 }catch(e){return reply(e instanceof WebhookError?e.status:503);}
});
