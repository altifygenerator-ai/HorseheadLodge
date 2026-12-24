import {coexistenceRequested} from './public-shadow-policy.mjs';
import {newestInquiry,reviewReason} from './inquiry-guide';
import { randomUUID } from 'node:crypto';
import { activity, database, enqueue, inventoryLock } from './db';
import { archivedReplies, calendarConfigured, createDraft, draftStillPending, graphConfigured, inbox, previewLeadFolders, projectTour, removeTour, sendDraft, OutlookScopeReviewError } from './graph';
import { bookTour, BookingConflict, changeTourStatus, emailValid, readOffer, recordInquiry, tourTime, uuidValid } from './operations';
import { composeReply, screen } from './concierge';
import { identifyFolderMail, identifyMail, isAutomaticMail } from './intake';
import type { LeadFolderKey } from './graph';
import { previewShadowAllowed, previewShadowStart } from './outlook-shadow';
import { shadowStartValid } from './outlook-shadow-state';
import { deliverSms,leadAutomationPaused } from './sms';
import { followUpDays, followUpCopy } from './followups';

type Job = {
  id: string; job_key: string; lead_id: string | null; kind: string; status: string;
  payload: { [key: string]: string | number }; attempts: number; lease_token: string; provider_id: string | null;
};
type Lead = { id: string; email: string; opted_out: boolean; touch_version: number; stage: string };
type Message = { id: string; body: string; subject: string; outlook_id: string | null };
type Tour = { id: string; starts_at: Date; ends_at: Date; status: string; outlook_id: string | null };
const base = () => (process.env.HORSEHEAD_PUBLIC_URL || 'https://horseheadlakelodge.com').replace(/\/$/, '');
const workerMode = () => process.env.VERCEL_ENV !== 'preview' && process.env.HORSEHEAD_SEND_MODE === 'live' ? 'live' : 'shadow';

import {review as reviewShadow} from './shadow-review';
import {syncWindows,checkThreads} from './shadow-calendar';

export async function pollMailbox(origin:'manual'|'scheduler'='manual') {
  if (!graphConfigured()) return 0;
  if(process.env.VERCEL_ENV==='preview'||process.env.HHL_STAFF_DESK==='true'){
    if(!previewShadowAllowed())throw Error('Preview Outlook intake disabled.');
    const start=await previewShadowStart();
    if(!start)return 0;
    if(!shadowStartValid(start))throw Error('Invalid shadow start date.');
    const initial=new Date(start);
    // Run scope and exact folder checks afresh on each pass. No entire-inbox fallback.
    const health=async(key:string,status:string)=>database()`insert into public.venue_integration_health(key,status) values(${key},${status})
      on conflict(key) do update set status=excluded.status,checked_at=now()`;
    let folders:Awaited<ReturnType<typeof previewLeadFolders>>;
    try{folders=await previewLeadFolders();}
    catch(error){
      await health('outlook_poll_scope_diagnostic',error instanceof OutlookScopeReviewError?error.diagnostic:'metadata_unavailable');
      await health('outlook_poll_last','scope_or_folder_review');throw Error('Outlook scope or folder review required.');
    }
    await health('outlook_poll_scope_diagnostic','verified');
    const [run]=await database()`insert into pms_private.outlook_run(origin) values(${origin}) returning id`;
    try{
    const results=await Promise.allSettled(folders.map(async f=>{
      try{
        const stats=await pollFolder(initial,f.id,f.key);
        await health('outlook_poll_'+f.key,'checked; imported='+stats.imported+'; review='+stats.review+'; ignored='+stats.ignored);
        return stats.imported;
      }catch(error){await health('outlook_poll_'+f.key,'error');throw error;}
    }));
    const failed=results.some(r=>r.status==='rejected');
    await health('outlook_poll_last',failed?'partial_error':'checked');
    if(failed)throw Error('One or more Outlook folders need review.');
    const imported=results.reduce((n,r)=>n+(r.status==='fulfilled'?r.value:0),0);
    await database()`update pms_private.outlook_run set imported=${imported},outcome='checking calendar' where id=${run.id}`;
    const busy=await syncWindows();
    await checkThreads();
    // Only the verified preview selection can enter the history path.
    const deadline=Date.now()+24000;
    const archived=await Promise.allSettled(folders.map(async f=>{
      try{
        await archiveFolder(f.id,f.key,false);
        await health('history_recent_'+f.key,'checked');
        for(let page=0;page<22&&Date.now()<deadline;page++){
          try{if(!await archiveFolder(f.id,f.key,true,14))break;}
          catch(error){
            if(!(error instanceof Error)||!error.message.includes('continuation'))throw error;
            if(!await archiveFolder(f.id,f.key,true,3))break;
          }
        }
        await health('history_range_'+f.key,'checked');
      }catch(err){
        const e=err as {code?:string;status?:number;message?:string};
        const code=String(e?.status??e?.code??'');
        const reason=/^[A-Z0-9]{3,5}$/.test(code)?code:e?.message==='History interval mismatch'?'interval':e?.message?.includes('Graph result')?'limit':e?.message?.includes('continuation')?'pagination':String((err as Error)?.name??'unknown').replace(/[^a-zA-Z]/g,'').slice(0,25);
        await health('history_range_'+f.key,'review '+reason);
        throw Error('History unavailable');
      }
    }));
    if(Date.now()<deadline+4000){
      try{
        const recent=await database()<{thread_id:string}[]>`select thread as thread_id from pms_private.desk_threads left join pms_private.desk_reply_cursor using(thread)
 where last_seen>now()-interval '30 days' order by (last_seen>coalesce(checked_at,'epoch'::timestamptz)) desc,checked_at nulls first,last_seen desc limit 4`;
        for(const {thread_id} of recent){
          if(Date.now()>deadline+6500)throw Error('Thread budget');
          await Promise.all((['inbox','sentitems'] as const).map(async folder=>{
            const replies=await archivedReplies(folder,thread_id);
            for(const m of replies){
              if(m.isDraft)continue;
              if(!m.id||!Number.isFinite(Date.parse(m.receivedDateTime)))throw Error('Invalid reply');
              await database()`insert into pms_private.outlook_history(message_id,folder,thread_id,internet_id,received_at,sender,subject,body_text,has_attachments)
              values(${m.id},${folder},${thread_id},${m.internetMessageId??null},${new Date(m.receivedDateTime)},${m.from?.emailAddress?.address??null},${m.subject??null},${m.body?.content??null},${m.hasAttachments??null}) on conflict(message_id) do nothing`;
            }
          }));
          await database()`insert into pms_private.desk_reply_cursor(thread,checked_at) values(${thread_id},now()) on conflict(thread) do update set checked_at=excluded.checked_at`;
        }
        await health('history_replies','checked '+recent.length);
      }catch{await health('history_replies','review');archived.push({status:'rejected',reason:'reply check'});}
    }
    await health('outlook_history_last',archived.some(r=>r.status==='rejected')?'review':'checked');
    await database()`update pms_private.outlook_run set finished_at=now(),outcome='checked',imported=${imported},busy=${busy} where id=${run.id}`;
    if(archived.some(r=>r.status==='rejected'))throw Error('History review');
    return imported;
    }catch(error){
      await database()`update pms_private.outlook_run set finished_at=now(),outcome=case when outcome='checked' then 'history review' when imported is null then 'mail review' else 'calendar review' end where id=${run.id}`;
      throw error;
    }
  }
  // Existing single-folder non-preview behavior is unchanged pending production approval.
  if(!process.env.HORSEHEAD_INBOX_START_AT||!process.env.HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID)return 0;
  const initial=new Date(process.env.HORSEHEAD_INBOX_START_AT);
  if(!Number.isFinite(+initial))throw Error('Invalid inbox start date.');
  return (await pollFolder(initial,process.env.HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID)).imported;
}

async function pollFolder(initial:Date,folder:string,key?:LeadFolderKey) {
  const cursorKey=key?'inbox_cursor:'+key+':'+folder:'inbox_cursor';
  const [cursor] = await database()<{ value: string }[]>`select value from venue_state where key=${cursorKey}`;
  const previous=cursor?Date.parse(cursor.value):+initial;
  if(!Number.isFinite(previous))throw Error('Invalid inbox cursor.');
  // Graph preserves receivedDateTime when rules or staff move older mail.
  // Replay only the pinned preview folders. Unique capture IDs absorb repeats.
  const replayMinutes = key ? 48 * 60 : 15;
  const since = new Date(Math.max(+initial, previous - replayMinutes * 60 * 1000));
  const cursorEnd = new Date();
  const messages = (await inbox(since,folder)).sort((a,b) => Date.parse(a.receivedDateTime) - Date.parse(b.receivedDateTime));
  let count = 0, review = 0, ignored = 0;
  for (const item of messages) {
    if(!item.id||!Number.isFinite(Date.parse(item.receivedDateTime)))throw Error('Invalid Outlook message metadata.');
    if(Date.parse(item.receivedDateTime)<+initial)continue;
    const from = key?identifyFolderMail(item,key):identifyMail(item);
    if (!from) {ignored++;continue;}
    if(key){
      const subject=(item.subject??'').slice(0,180);
      const automatic=isAutomaticMail(item);
      const body=item.body?.content??'';
      const intent=screen(subject+' '+body);
      const advice=reviewShadow(subject,body,from.email,item.replyTo?.length??0,automatic,intent.topics);
      const topic=intent.topics.length===1?intent.topics[0]:null;
      const added=await database()`insert into pms_private.outlook_capture
        (external_id,folder,source,received_at,subject,reply_address,decision,draft,thread_id,internet_id,review_topic)
        values(${item.id},${key},${from.source},${new Date(item.receivedDateTime)},${subject},${from.email||null},${advice.decision},${advice.draft},${item.conversationId??null},${item.internetMessageId??null},${topic})
        on conflict do nothing returning external_id`;
      if(added.length){ count++; if(!advice.draft)review++; }
      continue;
    }
    if (!from.email) {
      const queued=await database().begin(async tx => {
        const [existing] = await tx`select id from venue_messages where external_id=${'outlook:'+item.id}`;
        const [legacy] = await tx`select event_id from venue_receipts where event_id=${'marketplace:'+item.id}`;
        if(existing||legacy)return false;
        const [receipt] = await tx`insert into venue_receipts(event_id) values (${'outlook:' + item.id})
          on conflict do nothing returning event_id`;
        if (!receipt) return false;
        await activity(tx, null, 'marketplace_needs_recipient', { source: from.source, ...(key?{folder:key,subject:(item.subject??'').slice(0,180),receivedAt:new Date(item.receivedDateTime).toISOString()}: {}) });
        await enqueue(tx, 'sender-review:' + item.id, 'email', null, {
          template: 'staff', subject: 'Review a ' + from.source + ' inquiry',
          text: 'The inquiry did not provide a verified guest reply address. Check the inquiry folder in Outlook.',
        });
        return true;
      });
      if(queued)review++;
      continue;
    }
    const body = item.body?.content?.trim().slice(0, 12000);
    if (body && await recordInquiry({ ...from, body, id: 'outlook:' + item.id, outlookId: item.id,
      subject: (item.subject ?? 'Your Horsehead Lake Lodge inquiry').slice(0, 180), receivedAt: new Date(item.receivedDateTime) })) count++;
  }
  await database()`insert into venue_state(key,value) values (${cursorKey},${cursorEnd.toISOString()})
    on conflict (key) do update set value=greatest(venue_state.value,excluded.value)`;
  return {imported:count,review,ignored};
}

async function claim() {
  const lease = randomUUID();
  return database().begin(async tx => {
    const [job] = await tx<Job[]>`
      with next_job as (
        select id from venue_jobs where due_at<=now() and
          (status='queued' or (status='running' and lease_until < now()))
        order by case when kind='respond' then 0 when kind='follow_up' then 2 else 1 end,due_at
        limit 1 for update skip locked
      )
      update venue_jobs j set status='running', attempts=attempts+1, lease_until=now()+interval '5 minutes',lease_token=${lease}
      from next_job where j.id=next_job.id returning j.*`;
    return job;
  });
}

async function finish(job: Job, status: 'sent' | 'skipped') {
  await database()`update venue_jobs set status=${status},lease_until=null,lease_token=null,last_error=null
    where id=${job.id} and lease_token=${job.lease_token}`;
  return status;
}

const guestJob=(job:Job)=>['respond','follow_up','sms','sms_reply'].includes(job.kind)||
  (job.kind==='email'&&job.payload.template!=='staff');
async function guestJobEligible(job:Job){
  if(!guestJob(job))return true;
  const [lease]=await database()`select id from venue_jobs where id=${job.id} and status='running' and lease_token=${job.lease_token}::uuid and lease_until>now()`;
  return Boolean(lease)&&!(await leadAutomationPaused(job.lead_id));
}
async function prepare(job: Job, to: string, subject: string, text: string, replyTo?: string) {
  if(!await guestJobEligible(job))return finish(job,'skipped');
  if (workerMode() === 'shadow') {
    await database().begin(async tx => {
      await activity(tx, job.lead_id, 'draft_prepared', { subject, text, jobId: job.id });
      await tx`update venue_jobs set status='skipped',lease_until=null,lease_token=null
        where id=${job.id} and lease_token=${job.lease_token}`;
    });
    return 'skipped' as const;
  }
  await database()`insert into venue_email_deliveries(job_id,lead_id,recipient,subject,body)
    values(${job.id},${job.lead_id},${to},${subject},${text}) on conflict(job_id) do nothing`;
  let id = job.provider_id;
  if (!id) {
    id = (await createDraft(to, subject, text, replyTo)).id;
    const [lease] = await database()`update venue_jobs set provider_id=${id} where id=${job.id}
      and lease_token=${job.lease_token} returning id`;
    if (!lease) throw new Error('Job lease was lost.');
    await database()`update venue_email_deliveries set provider_id=${id},status='draft',updated_at=now() where job_id=${job.id}`;
  }
  if (job.kind === 'follow_up' || job.kind === 'respond') {
    const [current] = await database()<Lead[]>`select * from venue_leads where id=${job.lead_id}`;
    if (!current || current.opted_out || current.touch_version !== Number(job.payload.version)) {
      return finish(job, 'skipped');
    }
  }
  if(!await guestJobEligible(job))return finish(job,'skipped');
  await sendDraft(id);
  return recordSent(job);
}

async function recordSent(job: Job) {
  await database().begin(async tx => {
    const [done] = await tx<Job[]>`update venue_jobs set status='sent',lease_until=null,lease_token=null,last_error=null
      where id=${job.id} and lease_token=${job.lease_token} returning *`;
    if (!done) return;
    await tx`update venue_email_deliveries set status='sent',updated_at=now() where job_id=${job.id}`;
    await activity(tx, job.lead_id, 'email_sent', { jobId: job.id });
    if (job.kind !== 'respond' || Number(done.payload.review) !== 0 || !job.lead_id) return;
    const version = Number(job.payload.version);
    const [owner] = await tx`update venue_leads set stage='contacted' where id=${job.lead_id}
      and stage in ('inquiry','contacted') and touch_version=${version} and not opted_out returning id`;
    if (!owner || await leadAutomationPaused(job.lead_id,tx)) return;
    const [sms]=await tx<{phone:string;touch_version:number}[]>`select phone,touch_version from venue_sms_contacts
      where lead_id=${job.lead_id} and opt_in_at is not null and opted_out_at is null`;
    if(sms) await enqueue(tx,'sms-initial:'+job.payload.messageId,'sms',job.lead_id,{
      phone:sms.phone,smsVersion:sms.touch_version,version,template:'initial'});
    for (const day of followUpDays()) {
      const due=new Date(Date.now()+day*86400000);
      if(day===1 && sms) {
        await enqueue(tx,'sms-follow-up:'+job.payload.messageId+':'+day,'sms',job.lead_id,
          {phone:sms.phone,smsVersion:sms.touch_version,version,template:'follow_up',day},due);
      } else {
        await enqueue(tx, 'follow-up:' + job.payload.messageId + ':' + day, 'follow_up', job.lead_id,
          { messageId: job.payload.messageId, version, day }, due);
      }
    }
  });
  return 'sent' as const;
}

async function reply(job: Job, lead: Lead, message: Message) {
  const subject = /^re:/i.test(message.subject) ? message.subject : 'Re: ' + message.subject;
  if (lead.opted_out || lead.touch_version !== Number(job.payload.version)) return finish(job, 'skipped');
  const line = message.body.split(/\r?\n/).find(l => l.trim())?.trim() ?? '';
  const book = /^BOOK (\S+)$/i.exec(line);
  const update = /^(CONFIRM|CANCEL) ([0-9a-f-]+)$/i.exec(line);
  if (message.outlook_id && workerMode() === 'live' && book) {
    const offer = readOffer(lead.email, book[1]);
    if (offer) {
      try {
        await bookTour({ email: lead.email, name: '', at: offer.at, requestId: offer.id, source: 'agent', method: 'reply' });
        return finish(job, 'skipped');
      } catch (error) {
        if (!(error instanceof BookingConflict)) throw error;
      }
    }
    return prepare(job, lead.email, subject, 'That tour time is no longer available. Choose another time at ' + base() + '/tour-booking.', message.outlook_id);
  }
  if (message.outlook_id && workerMode() === 'live' && update && uuidValid(update[2])) {
    await changeTourStatus(update[2], update[1].toLowerCase() === 'confirm' ? 'confirmed' : 'canceled', lead.email);
    return finish(job, 'skipped');
  }
  const fresh=newestInquiry(message.body);
  const manual=!fresh||!!reviewReason(fresh);
  const answer = manual ? {review:true,text:'',facts:[],windows:[]} : await composeReply(lead.email, fresh);
  await database().begin(async tx => {
    if (answer.review) {
      await activity(tx, lead.id, 'review_requested', { messageId: message.id });
      await tx`update venue_leads set stage='review' where id=${lead.id} and stage in ('inquiry','contacted','review')`;
      await enqueue(tx, 'staff-inquiry:' + message.id, 'email', lead.id, {
        template: 'staff', subject: 'Horsehead inquiry needs your help',
        text: 'An inquiry is ready for review in the Horsehead operations dashboard: ' + base() + '/operations.',
      });
    }
    await tx`update venue_jobs set payload=payload || ${tx.json({ review: answer.review ? 1 : 0 })}::jsonb
      where id=${job.id} and lease_token=${job.lease_token}`;
    await activity(tx, lead.id, 'reply_sourced', { messageId: message.id, facts: answer.facts, windows: answer.windows });
  });
  if(answer.review)return finish(job, 'skipped');
  return prepare(job, lead.email, subject, answer.text, message.outlook_id ?? undefined);
}

async function processJob(job: Job) {
  if(!await guestJobEligible(job))return finish(job,'skipped');
  // Previously queued automatic inbound SMS replies are permanently retired.
  if(job.kind==='sms_reply')return finish(job,'skipped');
  const [lead] = job.lead_id
    ? await database()<Lead[]>`select * from venue_leads where id=${job.lead_id}` : [];
  const tourId = typeof job.payload.tourId === 'string' ? job.payload.tourId : null;
  const [tour] = tourId ? await database()<Tour[]>`select * from venue_tours where id=${tourId}` : [];
  if (job.kind === 'sms') {
    if(!lead || lead.opted_out) return finish(job,'skipped');
    const phone=String(job.payload.phone);
    let body='';
    if(job.payload.template==='initial'||job.payload.template==='follow_up'){
      if(lead.stage!=='contacted'||lead.touch_version!==Number(job.payload.version))return finish(job,'skipped');
      body=job.payload.template==='initial'?'Thanks for contacting Horsehead Lake Lodge. We sent you an email with more information. You can choose a tour at '+base()+'/tour-booking.':followUpCopy(Number(job.payload.day),base());
    } else {
      if(!tour||tour.status==='canceled'&&job.payload.template!=='canceled')return finish(job,'skipped');
      if(job.payload.template==='confirmation')body='Your Horsehead Lake Lodge tour is scheduled for '+tourTime(tour.starts_at)+'. Reply with questions or call the lodge to make changes.';
      if(job.payload.template==='reminder')body='A reminder from Horsehead Lake Lodge: your tour is '+tourTime(tour.starts_at)+'.';
      if(job.payload.template==='canceled')body='Your Horsehead Lake Lodge tour has been canceled. Choose another time at '+base()+'/tour-booking.';
    }
    if(!body)return finish(job,'skipped');
    const delivery=await deliverSms(job,phone,body.slice(0,1350)+' Reply STOP to opt out.');
    return finish(job,delivery);
  }
  if (job.kind === 'tour_sync') {
    if (!tour || !calendarConfigured() || workerMode() !== 'live') return finish(job, 'skipped');
    if (tour.status === 'canceled') {
      if (tour.outlook_id) await removeTour(tour.outlook_id);
    } else if (!tour.outlook_id) {
      const event = await projectTour(tour);
      await database().begin(async tx => {
        await inventoryLock(tx);
        await tx`update venue_tours set outlook_id=${event.id} where id=${tour.id}`;
      });
      const [current] = await database()<Tour[]>`select * from venue_tours where id=${tour.id}`;
      if (current.status === 'canceled') await removeTour(event.id);
    }
    return finish(job, 'sent');
  }
  if (job.kind === 'tour_outcome') {
    if (!tour || !['scheduled','confirmed'].includes(tour.status)) return finish(job, 'skipped');
    return staffMessage(job, 'Record the Horsehead tour outcome',
      'The tour at ' + tourTime(tour.starts_at) + ' has ended. Record the outcome at ' + base() + '/operations.');
  }
  if (job.kind === 'email') {
    if (job.payload.template === 'staff') return staffMessage(job, String(job.payload.subject), String(job.payload.text));
    if (job.payload.template === 'deposit' && lead) {
      return prepare(job, lead.email, 'Horsehead Lake Lodge | Deposit received', String(job.payload.text));
    }
    if (!tour || !lead || lead.opted_out) return finish(job, 'skipped');
    if (tour.status === 'canceled' && job.payload.template !== 'canceled') return finish(job, 'skipped');
    const templates: Record<string, string> = {
      confirmation: 'Your tour is scheduled for ' + tourTime(tour.starts_at) + '. Reply CONFIRM ' + tour.id +
        ' to confirm, or CANCEL ' + tour.id + ' to cancel. We’ll meet at Horsehead Lake Lodge.',
      reminder: 'Your Horsehead Lake Lodge tour is at ' + tourTime(tour.starts_at) + '. See you at the lodge.',
      canceled: 'Your Horsehead Lake Lodge tour has been canceled. You can pick a new time at ' + base() + '/tour-booking.',
      thanks: 'Thanks for visiting Horsehead Lake Lodge. If you have a question about the date or package you saw, reply here and we’ll help.',
    };
    return prepare(job, lead.email, 'Your Horsehead Lake Lodge tour', templates[String(job.payload.template)]);
  }
  if (!lead || lead.opted_out) return finish(job, 'skipped');
  const [message] = await database()<Message[]>`select id,body,subject,outlook_id from venue_messages where id=${String(job.payload.messageId)}`;
  if (!message) return finish(job, 'skipped');
  if (job.kind === 'respond') return reply(job, lead, message);
  if (lead.stage !== 'contacted' || lead.touch_version !== Number(job.payload.version)) return finish(job, 'skipped');
  return prepare(job, lead.email, 'Horsehead Lake Lodge | Checking in',
    followUpCopy(Number(job.payload.day ?? 4),base()) + ' Reply STOP to end follow-ups.', message.outlook_id ?? undefined);
}

async function staffMessage(job: Job, subject: string, text: string) {
  const to = process.env.HORSEHEAD_STAFF_EMAIL?.trim().toLowerCase() ?? '';
  return emailValid(to) ? prepare(job, to, subject, text) : finish(job, 'skipped');
}

export async function runJobs(budgetMs = 40_000) {
  if(coexistenceRequested())return 0;
  const stoppedAt = Date.now() + budgetMs;
  let count = 0;
  while (count < 25 && Date.now() < stoppedAt) {
    const job = await claim();
    if (!job) break;
    try {
      if (job.kind!=='sms' && job.kind!=='sms_reply' && job.provider_id && graphConfigured() && workerMode() === 'live' && !(await draftStillPending(job.provider_id))) {
        await recordSent(job);
      } else {
        await processJob(job);
      }
    } catch (error) {
      const message = error instanceof Error ? error.name + ': ' + error.message : 'Unknown delivery error';
      const safe = message.replace(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/ig, '[email]').replace(/\+\d{8,15}/g,'[phone]').slice(0, 220);
      await database()`update venue_jobs set status=${job.attempts >= 5 ? 'failed' : 'queued'},
        due_at=now()+make_interval(mins=>${Math.min(60, 2 ** job.attempts)}),last_error=${safe},
        lease_until=null,lease_token=null where id=${job.id} and lease_token=${job.lease_token}`;
    }
    count++;
  }
  return count;
}

async function archiveFolder(folder:string,key:LeadFolderKey,backfill:boolean,days=30){
 const sql=database();
 const [cursor]=await sql<{before_at:Date}[]>`select before_at from pms_private.outlook_history_cursor where folder=${folder}`;
 const now=new Date();
 const end=backfill&&cursor?cursor.before_at:now;
 const start=new Date(Math.max(Date.UTC(2025,4,1),+end-(backfill?days:2)*86400000));
 if(+start>=+end)return false;
 const rows=(await inbox(start,folder,backfill?end:undefined)).filter(m=>!m.isDraft&&!(Date.parse(m.receivedDateTime)>=+end)).map(m=>{
   const received=Date.parse(m.receivedDateTime);
   if(!m.id||!Number.isFinite(received)||received<+start||received>=+end)throw Error('History interval mismatch');
   return {id:m.id,t:m.conversationId,mid:m.internetMessageId,r:m.receivedDateTime,
     sender:m.from?.emailAddress?.address,subject:m.subject,body:m.body?.content,attachments:m.hasAttachments};
 });
 await sql.begin(async tx=>{
   for(let i=0;i<rows.length;i+=25){
     const chunk=JSON.stringify(rows.slice(i,i+25));
     await tx`insert into pms_private.outlook_history(message_id,folder,thread_id,internet_id,received_at,sender,subject,body_text,has_attachments)
       select id,${key},t,mid,r,sender,subject,body,attachments from jsonb_to_recordset(${chunk}::text::jsonb)
       as h(id text,t text,mid text,r timestamptz,sender text,subject text,body text,attachments boolean)
       on conflict(message_id) do nothing`;
   }
   if(backfill)await tx`insert into pms_private.outlook_history_cursor(folder,before_at) values(${folder},${start})
      on conflict(folder) do update set before_at=least(outlook_history_cursor.before_at,excluded.before_at)`;
 });
 return true;
}

