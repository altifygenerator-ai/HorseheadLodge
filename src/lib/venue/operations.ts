import {coexistenceRequested,coexistenceAllowed} from './public-shadow-policy.mjs';
import {turnstileConfig} from './turnstile.mjs';
import { createHmac, randomUUID } from 'node:crypto';
import { activity, database, enqueue, inventoryLock, type Transaction } from './db';
import { busyTimes, calendarConfigured } from './graph';
import { explicitOptOut,newestInquiry,suspectOptOut } from './inquiry-guide';
import { sameSecret } from './access';
import type { Source } from './intake';
import { leadAutomationPaused,registerSmsOptIn } from './sms';

export const zone = 'America/Chicago';
export const entryEnabled = () => process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE === 'true' && Boolean(process.env.DATABASE_URL) && (!coexistenceRequested()||(coexistenceAllowed()&&turnstileConfig(process.env).mode==='live'));
export const emailValid = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
export const uuidValid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const tourTime = (date: Date) => new Intl.DateTimeFormat('en-US', {
  dateStyle: 'full', timeStyle: 'short', timeZone: zone,
}).format(date) + ' Central time';

export class BookingConflict extends Error {}


export async function upsertLead(tx: Transaction, email: string, name: string, source: Source) {
  const [lead] = await tx<{ id: string; opted_out: boolean; touch_version: number }[]>`
    insert into venue_leads(email,name,first_source) values (${email},${name},${source})
    on conflict (email) do update set name = case when venue_leads.name = '' then excluded.name else venue_leads.name end
    returning id, opted_out, touch_version`;
  return lead;
}

export async function recordInquiry(input: {
  email: string; name: string; body: string; subject: string; source: Source;
  id: string; outlookId?: string; receivedAt?: Date; smsOptInPhone?: string;
}) {
  return database().begin(async tx => {
    const [seen] = await tx`select id from venue_messages where external_id = ${input.id}`;
    if (seen) return false;
    if(input.outlookId&&input.id==='outlook:'+input.outlookId){
      // A moved message or previously review-only notification must not trigger a second response.
      const [legacy]=await tx`select event_id from venue_receipts where event_id=${'marketplace:'+input.outlookId}`;
      if(legacy)return false;
      const [receipt]=await tx`insert into venue_receipts(event_id) values(${input.id}) on conflict do nothing returning event_id`;
      if(!receipt)return false;
    }
    const lead = await upsertLead(tx, input.email, input.name, input.source);
    const [message] = await tx<{ id: string }[]>`
      insert into venue_messages(external_id,lead_id,source,body,subject,outlook_id,received_at)
      values (${input.id},${lead.id},${input.source},${input.body},${input.subject},${input.outlookId ?? null},${input.receivedAt ?? new Date()})
      on conflict (external_id) do nothing returning id`;
    if (!message) return false;
    if(!coexistenceRequested()&&input.smsOptInPhone && input.source==='website') await registerSmsOptIn(tx,input.smsOptInPhone,lead.id);
    const optOut = explicitOptOut(newestInquiry(input.body));
    const preferenceReview = !optOut && suspectOptOut(input.body);
    const [version] = await tx<{ touch_version: number }[]>`
      update venue_leads set touch_version = touch_version + 1, opted_out = opted_out or ${optOut}
      where id = ${lead.id} returning touch_version`;
    await activity(tx, lead.id, optOut ? 'opt_out' : preferenceReview ? 'contact_preference_review' : 'inquiry_received', { source: input.source, messageId: message.id });
    if (!optOut && !preferenceReview && !lead.opted_out && !(await leadAutomationPaused(lead.id,tx))) {
      await enqueue(tx, 'reply:' + message.id, 'respond', lead.id, { messageId: message.id, version: version.touch_version });
    }
    return true;
  });
}

type Window = { id: string; label: string; starts_at: Date; ends_at: Date; price_cents: number };
// The old published-window table is an archive, not authoritative inventory.
// Fail closed until approved mappings and the shared allocation ledger are wired.
export async function eventAvailability(_day: string | null = null, _limit = 100): Promise<Window[]> {
  throw new BookingConflict('Event availability needs staff confirmation.');
}

type Slot = { starts_at: Date; ends_at: Date; capacity: number };
async function availableTours(tx: Transaction | ReturnType<typeof database>, days: number, exact: Date | null = null) {
  return tx<Slot[]>`
    with dates as (
      select (now() at time zone ${zone})::date + g as d
      from generate_series(0,${days}) g
    ), raw_slots as (
      select a at time zone ${zone} as starts_at,
        (a + make_interval(mins=>h.duration_minutes)) at time zone ${zone} as ends_at, h.capacity
      from dates join venue_tour_hours h on extract(dow from dates.d) = h.weekday
      cross join lateral generate_series(dates.d + h.start_time,
        dates.d + h.end_time - make_interval(mins=>h.duration_minutes),
        make_interval(mins=>h.duration_minutes)) a
    ), slots as (select starts_at,ends_at,min(capacity)::integer as capacity from raw_slots group by starts_at,ends_at)
    select s.starts_at,s.ends_at,s.capacity from slots s
    where s.starts_at > now() and (${exact}::timestamptz is null or s.starts_at = ${exact}::timestamptz)
      and (
        (select count(*) from venue_tours t where t.status in ('scheduled','confirmed','attended')
          and tstzrange(t.starts_at,t.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)')) +
        (select count(*) from venue_legacy_tours t where t.status='pending'
          and tstzrange(t.starts_at,t.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)'))
      ) < s.capacity
      and not exists (select 1 from venue_event_windows w
        where ('tour' = any(w.resources) or (not w.public_listing and w.resources && array['ceremony','reception','deck','bridal']::text[]))
        and (w.state = 'booked' or (w.state = 'held' and w.expires_at > now()))
        and tstzrange(w.starts_at,w.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)'))
    ${process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration'?tx`and not exists(select 1 from pms_private.rehearsal_block b where b.resource_id='event-venue' and b.released_at is null and b.arrival::timestamp at time zone 'America/Chicago'<s.ends_at and b.departure::timestamp at time zone 'America/Chicago'>s.starts_at)`:tx``}
    order by s.starts_at
    limit 1000`;
}

export async function tourAvailability(days = 90) {
  if(coexistenceRequested()&&!calendarConfigured())throw new BookingConflict('Tour availability needs staff confirmation.');
  const slots = await availableTours(database(), days);
  if (!slots.length) return [];
  const [first, last] = [slots[0], slots[slots.length - 1]];
  const outlook = await unmanagedBusy(database(), first.starts_at, last.ends_at);
  return slots.filter(slot => !outlook.some(event => event.start < slot.ends_at && slot.starts_at < event.end));
}

// Ignore only calendar events positively matched to an unchanged local tour.
 // External events (including moved/canceled/missing mappings) remain conservative blocks.
async function unmanagedBusy(sql: ReturnType<typeof database> | Transaction, start: Date, end: Date) {
  const events = await busyTimes(start,end);
  if (!events.length) return events;
  const local = await sql<{outlook_id:string;starts_at:Date;ends_at:Date}[]>`
    select outlook_id,starts_at,ends_at from venue_tours
    where outlook_id is not null and status in ('scheduled','confirmed','attended')
    and tstzrange(starts_at,ends_at,'[)') && tstzrange(${start},${end},'[)')`;
  return events.filter(e => !local.some(t=> t.outlook_id===e.id && +t.starts_at===+e.start && +t.ends_at===+e.end));
}

type Booking = { id: string; lead_id: string; starts_at: Date; ends_at: Date; source: string };
export async function bookTour(input: {
  email: string; name: string; at: Date; requestId: string;
  source: 'direct' | 'agent' | 'staff'; method: 'website' | 'reply' | 'staff'; smsOptInPhone?: string; staffPhone?:string; staffNotes?:string;
}) {
  return database().begin(async tx => {
    await inventoryLock(tx);
    const [existing] = await tx<Booking[]>`select t.* from venue_tours t join venue_leads l on l.id=t.lead_id
      where t.request_id=${input.requestId} and l.email=${input.email}`;
    if (existing) return existing;
    const [slot] = await availableTours(tx, 90, input.at);
    if (!slot) throw new BookingConflict('That time is no longer open.');
    if(coexistenceRequested()&&!calendarConfigured())throw new BookingConflict('Tour availability needs staff confirmation.');
    const busy = calendarConfigured() && (await unmanagedBusy(tx, slot.starts_at, slot.ends_at)).some(
      event => event.start < slot.ends_at && slot.starts_at < event.end,
    );
    if (busy) throw new BookingConflict('That time is no longer open.');
    const lead = await upsertLead(tx, input.email, input.name, input.source === 'staff' ? 'staff' : 'public-calendar');
    const [active] = await tx`select id from venue_tours where lead_id=${lead.id}
      and status in ('scheduled','confirmed') and starts_at > now()`;
    if (active) throw new BookingConflict('A tour is already scheduled for this email.');
    if(!coexistenceRequested()&&input.smsOptInPhone && input.method==='website')await registerSmsOptIn(tx,input.smsOptInPhone,lead.id);
    const [lane] = await tx<{lane:number}[]>`
      select lane from generate_series(1,${slot.capacity}) as lane
      where not exists (select 1 from venue_tours t where t.slot_lane=lane
        and t.status in ('scheduled','confirmed','attended')
        and tstzrange(t.starts_at,t.ends_at,'[)') && tstzrange(${slot.starts_at},${slot.ends_at},'[)'))
      order by lane limit 1`;
    if (!lane) throw new BookingConflict('That time is no longer open.');
    const [tour] = await tx<Booking[]>`insert into venue_tours(request_id,lead_id,source,starts_at,ends_at,slot_lane)
      values (${input.requestId},${lead.id},${input.source},${slot.starts_at},${slot.ends_at},${lane.lane}) returning *`;
    if(input.method==='staff'&&(input.staffPhone||input.staffNotes)){
      await tx`insert into pms_private.tour_contact_details(tour_id,phone,notes)
        values (${tour.id},${input.staffPhone||null},${input.staffNotes||null})`;
    }
    await tx`update venue_leads set stage=case when stage='booked' then stage else 'tour' end,
      touch_version=touch_version+1 where id=${lead.id}`;
    await activity(tx, lead.id, 'tour_scheduled', { tourId: tour.id, source: input.source, method: input.method });
    await enqueue(tx, 'calendar:' + tour.id, 'tour_sync', lead.id, { tourId: tour.id });
    await enqueue(tx, 'tour-confirmation:' + tour.id, 'email', lead.id, { tourId: tour.id, template: 'confirmation' });
    const reminder = new Date(slot.starts_at.getTime() - 24 * 60 * 60 * 1000);
    if (reminder > new Date()) {
      await enqueue(tx, 'tour-reminder:' + tour.id, 'email', lead.id, { tourId: tour.id, template: 'reminder' }, reminder);
    }
    const [sms]=await tx<{phone:string}[]>`select phone from venue_sms_contacts where lead_id=${lead.id} and opt_in_at is not null and opted_out_at is null`;
    if(sms){
      await enqueue(tx,'tour-sms-confirmation:'+tour.id,'sms',lead.id,{phone:sms.phone,tourId:tour.id,template:'confirmation'});
      if(reminder>new Date())await enqueue(tx,'tour-sms-reminder:'+tour.id,'sms',lead.id,{phone:sms.phone,tourId:tour.id,template:'reminder'},reminder);
    }
    await enqueue(tx, 'tour-outcome:' + tour.id, 'tour_outcome', lead.id, { tourId: tour.id }, slot.ends_at);
    return tour;
  });
}

function offerMac(body: string) {
  const secret = process.env.HORSEHEAD_OFFER_SECRET;
  if (!secret || secret.length < 24) return null;
  return createHmac('sha256', secret).update(body).digest('base64url');
}

export function makeOffer(email: string, at: Date) {
  const body = [randomUUID(), at.getTime(), Date.now() + 48 * 60 * 60 * 1000].join('.');
  const mac = offerMac(email + ':' + body);
  return mac ? body + '.' + mac : null;
}

export function readOffer(email: string, code: string) {
  const [id, at, expires, mac, extra] = code.split('.');
  if (extra || !uuidValid(id) || !Number.isSafeInteger(Number(at)) || !Number.isSafeInteger(Number(expires)) ||
      Number(expires) < Date.now() || !mac) return null;
  const expected = offerMac(email + ':' + [id, at, expires].join('.'));
  if (!expected || !sameSecret(mac, expected)) return null;
  return { id, at: new Date(Number(at)) };
}

export async function changeTourStatus(id: string, status: string, leadEmail?: string) {
  return database().begin(async tx => {
    await inventoryLock(tx);
    const [tour] = await tx<{ id: string; lead_id: string; status: string; ends_at: Date }[]>`
      select t.id,t.lead_id,t.status,t.ends_at from venue_tours t join venue_leads l on l.id=t.lead_id
      where t.id=${id} and (${leadEmail ?? null}::text is null or l.email=${leadEmail ?? null})
      for update of t`;
    if (!tour || tour.status === status) return;
    if (!['scheduled','confirmed'].includes(tour.status)) throw new BookingConflict('This tour already has a final outcome.');
    if (['attended','no_show'].includes(status) && tour.ends_at > new Date()) {
      throw new BookingConflict('The tour is still upcoming.');
    }
    await tx`update venue_tours set status=${status} where id=${id}`;
    await activity(tx, tour.lead_id, 'tour_' + status, { tourId: id });
    if (status === 'canceled') {
      await enqueue(tx, 'calendar-cancel:' + id, 'tour_sync', tour.lead_id, { tourId: id });
      await enqueue(tx, 'tour-canceled:' + id, 'email', tour.lead_id, { tourId: id, template: 'canceled' });
      const [sms]=await tx<{phone:string}[]>`select phone from venue_sms_contacts where lead_id=${tour.lead_id} and opt_in_at is not null and opted_out_at is null`;
      if(sms)await enqueue(tx,'tour-sms-canceled:'+id,'sms',tour.lead_id,{phone:sms.phone,tourId:id,template:'canceled'});
      await tx`update venue_leads set stage=case when stage='tour' then 'contacted' else stage end where id=${tour.lead_id}`;
    }
    if (status === 'attended') {
      await enqueue(tx, 'tour-thanks:' + id, 'email', tour.lead_id, { tourId: id, template: 'thanks' });
    }
  });
}


