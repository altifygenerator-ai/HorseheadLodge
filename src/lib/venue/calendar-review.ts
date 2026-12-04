import { database, inventoryLock, activity } from './db';
import { calendarConfigured, fetchTourEvent, findTourEvents } from './graph';
import { emailValid, upsertLead, BookingConflict } from './operations';
import { randomUUID } from 'node:crypto';

// Observe one mapped appointment per worker pass; never delete or move an
// appointment on the strength of a provider mismatch.
export async function reviewCalendar(){
  if(!calendarConfigured()||process.env.HORSEHEAD_CALENDAR_REVIEW_ENABLED!=='true')return 0;
  const sql=database();
  const [tour]=await sql<{id:string;outlook_id:string;starts_at:Date;ends_at:Date}[]>`
    select t.id,t.outlook_id,t.starts_at,t.ends_at from venue_tours t
    left join venue_calendar_review r on r.tour_id=t.id
    where t.outlook_id is not null and t.status in ('scheduled','confirmed') and t.ends_at>now()
      and (r.last_seen_at is null or r.last_seen_at<now()-interval '15 minutes')
    order by r.last_seen_at nulls first,t.starts_at limit 1`;
  if(!tour)return 0;
  const event=await fetchTourEvent(tour.outlook_id);
  const issue=!event?'missing':event.canceled?'canceled':+event.start!==+tour.starts_at||+event.end!==+tour.ends_at?'time_changed':'matched';
  await sql`insert into venue_calendar_review(tour_id,issue,observed_start,observed_end,resolved_at)
    values(${tour.id},${issue},${event?.start??null},${event?.end??null},case when ${issue}='matched' then now() else null end)
    on conflict(tour_id) do update set issue=excluded.issue,observed_start=excluded.observed_start,
      observed_end=excluded.observed_end,last_seen_at=now(),resolved_at=excluded.resolved_at`;
  return 1;
}

// Incorporate one observed legacy appointment only if the selected Outlook
// calendar uniquely confirms the same guest and exact interval. No send jobs,
// no provider writes, no inferred attendance or booking attribution.
export async function adoptLegacyTour(key:string){
  if(!calendarConfigured())throw Error('Calendar is not authorized.');
  const sql=database();
  const [row]=await sql<{legacy_key:string;name:string;email:string|null;starts_at:Date;ends_at:Date;status:string}[]>`
    select * from venue_legacy_tours where legacy_key=${key}`;
  if(!row||row.status!=='pending'||!row.email||!emailValid(row.email)||row.ends_at<=new Date())throw Error('Legacy record needs review.');
  const normalize=(s:string)=>s.toLowerCase().replace(/\s+/g,' ').trim();
  const expected=normalize(row.name)+' - appointment with horsehead lake lodge';
  const matches=(await findTourEvents(row.starts_at,row.ends_at)).filter(e=>normalize(e.subject)===expected&&+e.start===+row.starts_at&&+e.end===+row.ends_at);
  if(matches.length!==1)throw Error('No unique Outlook event match.');
  const event=matches[0];
  return sql.begin(async tx=>{
    await inventoryLock(tx);
    const [fresh]=await tx`select status from venue_legacy_tours where legacy_key=${key} for update`;
    if(fresh?.status!=='pending')return;
    const [linked]=await tx`select t.id,l.email from venue_tours t join venue_leads l on l.id=t.lead_id where t.outlook_id=${event.id}`;
    if(linked&&linked.email!==row.email)throw Error('Provider event already linked to another lead.');
    let tourId=linked?.id as string|undefined;
    if(!tourId){
      const lead=await upsertLead(tx,row.email!,row.name,'legacy');
      const [lane]=await tx<{lane:number}[]>`select lane from generate_series(1,2) as lane
        where not exists(select 1 from venue_tours t where t.slot_lane=lane and t.status in ('scheduled','confirmed','attended')
          and tstzrange(t.starts_at,t.ends_at,'[)')&&tstzrange(${row.starts_at},${row.ends_at},'[)')) order by lane limit 1`;
      if(!lane)throw new BookingConflict('All tour lanes are occupied.');
      const [tour]=await tx`insert into venue_tours(request_id,lead_id,source,starts_at,ends_at,slot_lane,outlook_id)
        values(${randomUUID()},${lead.id},'legacy',${row.starts_at},${row.ends_at},${lane.lane},${event.id}) returning id`;
      tourId=tour.id;
      await tx`update venue_leads set stage=case when stage in('booked','closed') then stage else 'tour' end,touch_version=touch_version+1 where id=${lead.id}`;
      await activity(tx,lead.id,'legacy_tour_reconciled',{tourId:tourId!});
    }
    await tx`update venue_legacy_tours set status='reconciled',provider_event_id=${event.id},live_tour_id=${tourId!} where legacy_key=${key}`;
  });
}
