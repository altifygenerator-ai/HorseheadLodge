'use server';
import {isolatedProductionDesk,coexistenceRequested} from '@/lib/venue/public-shadow-policy.mjs';
import {productionDesk} from '@/lib/venue/access';
import {randomBytes,createHash} from 'node:crypto';
import {redirect} from 'next/navigation';
import {database} from '@/lib/venue/db';
import {currentStaff} from '@/lib/venue/access';
const live=()=>isolatedProductionDesk()&&process.env.HHL_ENABLE_INVOICE_POSTING==='true';
const localDraftDesk=()=>productionDesk()||(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration'&&process.env.HORSEHEAD_SEND_MODE==='shadow'&&process.env.HORSEHEAD_SMS_MODE==='shadow'&&process.env.NEXT_PUBLIC_SITE_LIVE==='false'&&process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false'&&process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS==='false');
export async function checkDraft(f:FormData){
 const s=await currentStaff();
 const draft=String(f.get('draft')),issue=f.get('action')==='issue',item=String(f.get('item')||'');
 if(coexistenceRequested()||!s||s.role==='staff'||s.email==='bootstrap'||!/^[-a-f0-9]{36}$/.test(draft)||(issue&&(!live()||f.get('confirm')!=='yes'||!/^\d+$/.test(item))))redirect('/operations');
 const t=randomBytes(32).toString('hex'),sql=database();
 if(issue){
  const [context]=await sql`select to_jsonb(d)->>'event_window_id' as event_id,to_jsonb(d)->>'reservation_link_id' as reservation_id,to_jsonb(d)->>'contract_reviewed_at' as reviewed from pms_private.desk_drafts d where d.id=${draft}::uuid`;
  if(!context||((context.event_id||context.reservation_id)&&!context.reviewed))redirect('/operations?tab=invoices&error=invalid');
  if(context.event_id||context.reservation_id){
   const [valid]=context.event_id?await sql`select 1 from venue_event_windows where id=${context.event_id}::uuid and (state='booked' or (state='held' and expires_at>now()))`:await sql`select 1 from pms_private.reservation where id=${context.reservation_id}::uuid and (state='confirmed' or (state='held' and hold_expires_at>now()))`;
   if(!valid)redirect('/operations?tab=invoices&error=invalid');
  }
 }
 await sql`insert into pms_private.invoice_actions(ticket,draft,actor,action,item) values(${createHash('sha256').update(t).digest('hex')},${draft},${s.email},${issue?'issue':'review'},${item})`;
 const res=await fetch('https://jfvogwrrvvgzllnrxkgn.supabase.co/functions/v1/horsehead-books/invoice',{method:'POST',headers:{'x-hhl-invoice':t},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(28000)}).catch(()=>null);
 redirect('/operations?tab=invoices&'+(res?.ok?'saved=1':'error=books')+'#drafts');
}
export async function draftInvoice(f:FormData){
 const s=await currentStaff();
 if(!s||s.email==='bootstrap'||!localDraftDesk())redirect('/operations');
 const field=(n:string)=>String(f.get(n)||'').trim(),linked=field('bookingLink'),milestone=field('milestone'),contract=field('contractRef'),verified=field('contractVerified')==='yes',name=field('name'),email=field('email').toLowerCase(),desc=field('desc'),amount=field('amount'),day=field('day'),due=field('due');
 const valid=(d:string)=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
 if(!name||name.length>100||!desc||desc.length>300||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||!/^\d{1,8}(\.\d{1,2})?$/.test(amount)||Number(amount)<=0||!valid(day)||!valid(due))redirect('/operations?tab=invoices&error=invalid');
 const match=linked.match(/^(event|reservation):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
 if(linked&&(!match||!['deposit','second_deposit','balance','full','other'].includes(milestone)||contract.length>200||(verified&&!contract)))redirect('/operations?tab=invoices&error=invalid');
 if(!linked&&(milestone||contract||verified))redirect('/operations?tab=invoices&error=invalid');
 let rows;
 try{
 rows=await database().begin(async tx=>{
   if(match){
    const eventId=match[1]==='event'?match[2]:null,reservationId=match[1]==='reservation'?match[2]:null;
    const [booking]=eventId?await tx`select id from venue_event_windows where id=${eventId}::uuid and (state='booked' or (state='held' and expires_at>now())) and ${day}::date between (starts_at at time zone 'America/Chicago')::date and (ends_at at time zone 'America/Chicago')::date`:
      await tx`select r.id from pms_private.reservation r where r.id=${reservationId}::uuid and r.kind in ('wedding','cabin') and (r.state='confirmed' or (r.state='held' and r.hold_expires_at>now())) and exists(select 1 from pms_private.allocation a where a.reservation_id=r.id and a.state in ('held','confirmed') and a.start_date<=${day}::date and a.end_date>${day}::date)`;
    if(!booking)throw Error('Booking linkage requires current matching dates');
    return tx`with added as (insert into pms_private.desk_drafts(author,customer,email,description,service_day,due,amount,event_window_id,reservation_link_id,payment_milestone,contract_review_ref,contract_reviewed_at) values(${s.email},${name},${email},${desc},${day}::date,${due}::date,${amount}::numeric,${eventId}::uuid,${reservationId}::uuid,${milestone},${contract||null},case when ${verified} then now() end) on conflict do nothing returning id) insert into venue_staff_audit(actor,action) select ${s.email},'Saved linked local invoice draft '||id from added returning id`;
   }
   return tx`with added as (insert into pms_private.desk_drafts(author,customer,email,description,service_day,due,amount) values (${s.email},${name},${email},${desc},${day}::date,${due}::date,${amount}::numeric) on conflict do nothing returning id) insert into venue_staff_audit(actor,action) select ${s.email},'Saved local invoice draft '||id from added returning id`;
 });
 }catch{redirect('/operations?tab=invoices&error=invalid');}
 redirect('/operations?tab=invoices&'+(rows.length?'saved=1':'error=duplicate'));
}
