'use server';
import {redirect} from 'next/navigation';
import {randomUUID} from 'node:crypto';
import {currentStaff} from '@/lib/venue/access';
import {database,inventoryLock} from '@/lib/venue/db';
import {validDay,validBlock} from '@/lib/pms/calendar.mjs';

export async function changeBlock(form:FormData){
 const staff=await currentStaff();
 if(!staff||staff.role==='staff'||staff.email==='bootstrap'||process.env.VERCEL_ENV!=='preview'||
 process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration'||process.env.NEXT_PUBLIC_SITE_LIVE!=='false'||
 process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE!=='false')redirect('/operations');
 const party=String(form.get('party')||'').trim();
 const start=String(form.get('arrival')),end=String(form.get('departure'));
 const ids=form.getAll('resource').map(String).sort();
 const batch=String(form.get('release')??'');
 const day=String(form.get('day'));
 let result='invalid';
 try{
  if(batch?/^[a-f0-9-]{36}$/.test(batch):validBlock(start,end,ids)){
   if(!batch&&((staff.role==='manager'&&!party)||party.length>90||(party&&!ids.includes('event-venue'))||ids.some(id=>['shop-house','enclave'].includes(id))))throw Error('Invalid hold');
   result=await database().begin(async tx=>{
    await inventoryLock(tx);
    if(batch){
     const changed=await tx`update pms_private.rehearsal_block set released_at=now()
      where batch=${batch} and actor=${staff.email} and released_at is null returning resource_id`;
     return changed.length?'released':'missing';
    }
    const resources=await tx`select id from pms_private.resource where not active and id in ${tx(ids)} order by id for update`;
    if(resources.length!==ids.length)return 'invalid';
    const [conflict]=await tx`select 1 from pms_private.allocation where resource_id in ${tx(ids)}
     and state in ('held','confirmed','maintenance','external') and start_date<${end}::date and end_date>${start}::date
     union all select 1 from pms_private.rehearsal_block where released_at is null and resource_id in ${tx(ids)} and arrival<${end}::date and departure>${start}::date
     union all select 1 from venue_tours where 'event-venue' in ${tx(ids)} and status in ('scheduled','confirmed') and starts_at<(${end}::date::timestamp at time zone 'America/Chicago') and ends_at>(${start}::date::timestamp at time zone 'America/Chicago')
     union all select 1 from pms_private.desk_closed where resource_id in ${tx(ids)} and arrival<${end}::date and (departure is null or departure>${start}::date)
     union all select 1 from pms_private.lodge_busy where resource_id in ${tx(ids)} and first_day<${end}::date and last_day>${start}::date
     union all select 1 from pms_private.desk_migrated where resource_id in ${tx(ids)} and first_day<${end}::date and last_day>${start}::date
     union all select 1 from pms_private.desk_events where 'event-venue' in ${tx(ids)} and starts_at<(${end}::date::timestamp at time zone 'America/Chicago') and ends_at>(${start}::date::timestamp at time zone 'America/Chicago')
     union all select 1 from venue_event_windows where state in ('booked','held','closed')
     and starts_at<(${end}::date::timestamp at time zone 'America/Chicago') and ends_at>(${start}::date::timestamp at time zone 'America/Chicago') limit 1`;
    if(conflict)return 'conflict';
    const group=randomUUID();
    await tx`insert into pms_private.rehearsal_block ${tx(ids.map(resource_id=>({resource_id,batch:group,party:party||null,actor:staff.email,arrival:start,departure:end})))}`;
    return 'added';
   });
  }
 }catch(e){result=(e as {code?:string}).code==='23P01'?'conflict':'error';}
 const target=!batch&&validDay(start)?start:validDay(day)?day:'';
 redirect('/operations/calendar?day='+target+'&result='+result);
}

