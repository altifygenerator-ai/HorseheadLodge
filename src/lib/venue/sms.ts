import {coexistenceRequested} from './public-shadow-policy.mjs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import {staffForwardConfig} from './sms-forward-policy.mjs';
import { database, activity, type Transaction } from './db';

export const normalizePhone = (input: string) => {
  const cleaned=input.trim().replace(/[\s().-]/g,'');
  const phone=/^\d{10}$/.test(cleaned)?'+1'+cleaned:/^1\d{10}$/.test(cleaned)?'+'+cleaned:cleaned;
  return /^\+[1-9]\d{7,14}$/.test(phone)?phone:null;
};
export const smsConfigured = () => Boolean(
  /^AC[a-f0-9]{32}$/i.test(process.env.HORSEHEAD_TWILIO_ACCOUNT_SID ?? '') &&
  process.env.HORSEHEAD_TWILIO_AUTH_TOKEN &&
  /^MG[a-f0-9]{32}$/i.test(process.env.HORSEHEAD_TWILIO_MESSAGING_SERVICE_SID ?? '') &&
  process.env.HORSEHEAD_SMS_WEBHOOK_ORIGIN);
export const smsLive = () => !coexistenceRequested() && process.env.VERCEL_ENV!=='preview' && smsConfigured() && process.env.HORSEHEAD_SEND_MODE==='live' && process.env.HORSEHEAD_SMS_MODE==='live';
export const smsCallbackUrl=(jobId?:string) => {
  const origin=process.env.HORSEHEAD_SMS_WEBHOOK_ORIGIN;
  if(!origin)throw Error('SMS webhook origin not configured');
  const url=new URL(origin);
  if(url.protocol!=='https:'||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw Error('Invalid SMS webhook origin');
  return url.origin+'/api/venue/sms'+(jobId?'?job='+encodeURIComponent(jobId):'');
};
export function validateTwilioSignature(url:string, params:URLSearchParams, supplied:string, token:string) {
  if(!token||!supplied)return false;
  const keys=[...new Set(params.keys())].sort();
  let data=url;
  for(const key of keys)for(const value of [...new Set(params.getAll(key))].sort())data+=key+value;
  const actual=createHmac('sha1',token).update(data).digest('base64');
  const a=Buffer.from(actual), b=Buffer.from(supplied);
  return a.length===b.length&&timingSafeEqual(a,b);
}
export const smsCommand=(body:string, providerType?:string) => {
  const v=(providerType||body.trim()).toUpperCase();
  if(['STOP','STOPALL','UNSUBSCRIBE','CANCEL','END','QUIT','REVOKE','OPTOUT'].includes(v))return 'stop';
  if(['START','UNSTOP','OPTIN'].includes(v)||(providerType&&v==='YES'))return 'start';
  if(['HELP','INFO'].includes(v))return 'help';
  return null;
};

// Only an explicitly opted-in number from the native website may link with its
// email lead. Never move another lead's number or override a STOP via a form.
export async function registerSmsOptIn(tx:Transaction, phone:string, leadId:string) {
  const existing=await tx`select phone from venue_sms_contacts where lead_id=${leadId} and phone<>${phone}`;
  if(existing.length)return false;
  const [contact]=await tx`insert into venue_sms_contacts(phone,lead_id,opt_in_at,consent_source)
    values(${phone},${leadId},now(),'website_checkbox')
    on conflict(phone) do update set lead_id=excluded.lead_id,opt_in_at=coalesce(venue_sms_contacts.opt_in_at,now()),consent_source='website_checkbox'
    where (venue_sms_contacts.lead_id is null or venue_sms_contacts.lead_id=excluded.lead_id)
      and venue_sms_contacts.opted_out_at is null returning phone`;
  return Boolean(contact);
}

export async function receiveSms(input:{phone:string;sid:string;body:string;optOutType?:string}) {
  return database().begin(async tx=>{
    await tx`insert into venue_sms_contacts(phone) values(${input.phone}) on conflict do nothing`;
    const [message]=await tx`insert into venue_sms_messages(phone,provider_sid,direction,body,status)
      values(${input.phone},${input.sid},'inbound',${input.body.slice(0,4000)},'received')
      on conflict(provider_sid) do nothing returning id`;
    if(!message)return false;
    const command=smsCommand(input.body,input.optOutType);
    const [contact]=await tx<{lead_id:string|null;touch_version:number;opt_in_at:Date|null;opted_out_at:Date|null}[]>`
      update venue_sms_contacts set touch_version=touch_version+1,
      opted_out_at=case when ${command}='stop' then now() when ${command}='start' and ${Boolean(input.optOutType)} then null else opted_out_at end,
      opt_in_at=case when ${command}='start' and ${Boolean(input.optOutType)} then now() else opt_in_at end
      where phone=${input.phone} returning lead_id,touch_version,opt_in_at,opted_out_at`;
    // Inbound commands invalidate prior versions too; ordinary replies open a durable staff handoff.
    if(contact.lead_id) await tx`update venue_leads set touch_version=touch_version+1 where id=${contact.lead_id}`;
    await activity(tx,contact.lead_id,command==='stop'?'sms_opt_out':'sms_received',{messageId:message.id});
    if(!command){
      // A normal reply never generates an automatic customer reply. Unknown or
      // unconsented numbers still need staff review but never acquire consent.
      await tx`insert into pms_private.sms_handoff(phone,latest_message)
        values(${input.phone},${message.id})
        on conflict(phone) do update set latest_message=excluded.latest_message,
          updated_at=now(),resumed_at=null,resumed_by=null`;
      await tx`insert into pms_private.sms_handoff_alert(message_id,phone)
        values(${message.id},${input.phone}) on conflict do nothing`;
      if(contact.lead_id)await tx`update venue_jobs set status='skipped',lease_until=null,lease_token=null
        where lead_id=${contact.lead_id} and status='queued' and
        (kind in ('respond','follow_up','sms','sms_reply') or (kind='email' and coalesce(payload->>'template','')<>'staff'))`;
      await activity(tx,contact.lead_id,'sms_needs_review',{messageId:message.id});
    }
    return true;
  });
}

export async function leadAutomationPaused(leadId:string|null,tx:Transaction|ReturnType<typeof database>=database()) {
  if(!leadId)return false;
  const [row]=await tx`select exists(select 1 from pms_private.sms_handoff h
    join venue_sms_contacts c on c.phone=h.phone where c.lead_id=${leadId} and h.resumed_at is null) as paused`;
  return row.paused===true;
}
export async function acknowledgeSmsHandoff(phone:string,latest:string,actor:string) {
  return database().begin(async tx=>{
    const [current]=await tx`select latest_message from pms_private.sms_handoff where phone=${phone} and resumed_at is null for update`;
    if(!current||current.latest_message!==latest)return false;
    await tx`update pms_private.sms_handoff_alert set acknowledged_at=now(),acknowledged_by=${actor}
      where phone=${phone} and acknowledged_at is null`;
    await tx`insert into venue_staff_audit(actor,action) values(${actor},'sms_handoff_acknowledged')`;
    return true;
  });
}
export async function resumeSmsHandoff(phone:string,latest:string,actor:string) {
  return database().begin(async tx=>{
    // Lock in the same order as inbound receipt, and reject a stale staff view.
    const [contact]=await tx`select lead_id,opted_out_at from venue_sms_contacts where phone=${phone} for update`;
    if(!contact)return false;
    const [changed]=await tx`update pms_private.sms_handoff set resumed_at=now(),resumed_by=${actor}
      where phone=${phone} and latest_message=${latest}::uuid and resumed_at is null returning phone`;
    if(!changed)return false;
    // Pending guest sends never restart simply because a handoff is closed.
    if(contact.lead_id){
      await tx`update venue_leads set touch_version=touch_version+1 where id=${contact.lead_id}`;
      await tx`update venue_jobs set status='skipped',lease_until=null,lease_token=null where lead_id=${contact.lead_id}
        and status in ('queued','running') and (kind in ('respond','follow_up','sms','sms_reply') or (kind='email' and coalesce(payload->>'template','')<>'staff'))`;
    }
    await tx`update pms_private.sms_handoff_alert set acknowledged_at=now(),acknowledged_by=${actor}
      where phone=${phone} and acknowledged_at is null`;
    await tx`insert into venue_staff_audit(actor,action) values(${actor},'sms_handoff_resumed')`;
    await activity(tx,contact.lead_id,'sms_handoff_resumed',{messageId:latest});
    return true;
  });
}
// Optional manager forwarding is intentionally a preparation-only helper.
// Never expose a guest phone, name or message in the notification itself.
export function prepareInternalSmsAlert(input:{phone:string;verified:boolean;consented:boolean;deskOrigin:string}) {
  const phone=normalizePhone(input.phone);
  if(!phone||!input.verified||!input.consented)return null;
  try{
    const u=new URL(input.deskOrigin);
    if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash||u.username||u.password)return null;
    return {to:phone,body:'Horsehead Lake Lodge: A guest text needs your review. Open the staff desk: '+u.origin+'/operations/sms-handoff'};
  }catch{return null;}
}
// Called only after a verified provider inbound webhook commits. The manager
// alert stays visible in the PMS even if optional Twilio forwarding fails.
export async function forwardScottAlert(sid:string,fetcher=fetch){
  const config=staffForwardConfig();if(!config||!smsConfigured()||!/^SM[a-f0-9]{32}$/i.test(sid))return 'disabled';
  const sql=database();
  const [claimed]=await sql`update pms_private.sms_handoff_alert a set forward_state='submission_pending',forward_attempted_at=now()
    from venue_sms_messages m where m.id=a.message_id and m.provider_sid=${sid} and m.direction='inbound'
    and a.phone<>${config.to} and a.forward_state='pending' and a.acknowledged_at is null
    and a.created_at>=${config.activatedAt} and a.created_at>now()-interval '2 minutes'
    and not exists(select 1 from venue_sms_contacts c where c.phone=${config.to} and c.opted_out_at is not null)
    returning a.message_id`;
  if(!claimed)return 'skipped';
  try{
   const account=process.env.HORSEHEAD_TWILIO_ACCOUNT_SID!,token=process.env.HORSEHEAD_TWILIO_AUTH_TOKEN!;
   const result=await fetcher('https://api.twilio.com/2010-04-01/Accounts/'+account+'/Messages.json',{
     method:'POST',signal:AbortSignal.timeout(5000),redirect:'error',
     headers:{authorization:'Basic '+Buffer.from(account+':'+token).toString('base64'),'content-type':'application/x-www-form-urlencoded'},
     body:new URLSearchParams({To:config.to,MessagingServiceSid:process.env.HORSEHEAD_TWILIO_MESSAGING_SERVICE_SID!,Body:config.body})
   });
   if(!result.ok)throw Error('Staff notification rejected');
   const sent=await result.json();if(!/^SM[a-f0-9]{32}$/i.test(sent.sid??''))throw Error('Staff notification outcome unknown');
   await sql`update pms_private.sms_handoff_alert set forward_state='submitted',forward_sid=${sent.sid} where message_id=${claimed.message_id} and forward_state='submission_pending'`;
   return 'submitted';
  }catch{
   await sql`update pms_private.sms_handoff_alert set forward_state='uncertain' where message_id=${claimed.message_id} and forward_state='submission_pending'`.catch(()=>{});
   return 'uncertain';
  }
}
// Save a durable attempt BEFORE contacting the provider. If the worker crashes
// or a network result is ambiguous, never resend automatically; use callbacks
// or operator reconciliation instead.
export async function deliverSms(job:{id:string;lead_id:string|null;lease_token:string;payload:Record<string,string|number>}, phone:string, body:string) {
  const sql=database();
  const contact=await sql<{opt_in_at:Date|null;opted_out_at:Date|null;lead_id:string|null;touch_version:number}[]>`
    select opt_in_at,opted_out_at,lead_id,touch_version from venue_sms_contacts where phone=${phone}`;
  const eligible=async()=>!(await leadAutomationPaused(job.lead_id,sql))&&
    Boolean((await sql`select id from venue_jobs where id=${job.id} and status='running' and lease_token=${job.lease_token}::uuid and lease_until>now()`)[0]);
  if(!await eligible())return 'skipped' as const;
  if(!contact[0]?.opt_in_at||contact[0].opted_out_at||contact[0].lead_id!==job.lead_id||
    (job.payload.smsVersion!==undefined && Number(job.payload.smsVersion)!==contact[0].touch_version))return 'skipped' as const;
  if(!smsLive()) {
    await sql.begin(tx=>activity(tx,job.lead_id,'sms_draft_prepared',{text:body,jobId:job.id}));
    return 'skipped' as const;
  }
  const [attempt]=await sql`insert into venue_sms_messages(phone,direction,body,status,job_id)
    values(${phone},'outbound',${body.slice(0,1500)},'submission_pending',${job.id})
    on conflict(job_id) do nothing returning id`;
  if(!attempt) {
    const [prior]=await sql`select provider_sid,status from venue_sms_messages where job_id=${job.id}`;
    if(prior?.provider_sid)return 'sent' as const;
    throw Error('SMS submission outcome uncertain; reconcile before retrying.');
  }
  try {
    // Recheck after registering the attempt. STOP or a new inbound message may
    // have arrived in the meantime.
    const [current]=await sql`select c.*,l.opted_out,l.touch_version as lead_version,l.stage from venue_sms_contacts c left join venue_leads l on l.id=c.lead_id where c.phone=${phone}`;
    if(!await eligible()||!current?.opt_in_at||current.opted_out_at||current.lead_id!==job.lead_id||
      (current.opted_out || (job.payload.version!==undefined&&(Number(job.payload.version)!==current.lead_version||current.stage!=='contacted')) || (job.payload.smsVersion!==undefined&&Number(job.payload.smsVersion)!==current.touch_version))) {
      await sql`update venue_sms_messages set status='suppressed',updated_at=now() where id=${attempt.id}`;
      return 'skipped' as const;
    }
    const account=process.env.HORSEHEAD_TWILIO_ACCOUNT_SID!;
    const token=process.env.HORSEHEAD_TWILIO_AUTH_TOKEN!;
    const result=await fetch('https://api.twilio.com/2010-04-01/Accounts/'+account+'/Messages.json',{
      method:'POST',signal:AbortSignal.timeout(10000),
      headers:{authorization:'Basic '+Buffer.from(account+':'+token).toString('base64'),'content-type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({To:phone,MessagingServiceSid:process.env.HORSEHEAD_TWILIO_MESSAGING_SERVICE_SID!,Body:body.slice(0,1500),StatusCallback:smsCallbackUrl(job.id)}),
    });
    if(!result.ok)throw Error('SMS provider returned HTTP '+result.status+'; review before retry.');
    const sent:{sid:string;status:string}=await result.json();
    if(!/^SM[a-f0-9]{32}$/i.test(sent.sid))throw Error('SMS provider response requires reconciliation.');
    await sql`update venue_sms_messages set provider_sid=${sent.sid},status=case when status='submission_pending' then ${sent.status||'accepted'} else status end,updated_at=now() where id=${attempt.id}`;
    return 'sent' as const;
  } catch(error) {
    await sql`update venue_sms_messages set status='submission_uncertain',updated_at=now() where id=${attempt.id} and provider_sid is null`;
    throw error;
  }
}
export async function smsStatus(jobId:string,sid:string,status:string) {
  const rank:Record<string,number>={submission_pending:0,submission_uncertain:0,accepted:1,queued:2,sending:3,sent:4,delivered:5,undelivered:5,failed:5,canceled:5};
  if(!(status in rank))return;
  await database().begin(async tx=>{
    const [row]=await tx`select id,provider_sid,status from venue_sms_messages where job_id=${jobId} and direction='outbound' for update`;
    if(!row || (row.provider_sid&&row.provider_sid!==sid))return;
    if((rank[row.status]??99)>=5||(rank[row.status]??99)>rank[status])return;
    await tx`update venue_sms_messages set provider_sid=${sid},status=${status},updated_at=now() where id=${row.id}`;
  });
}
