'use server';

import { redirect } from 'next/navigation';
import { currentStaff, signIn, signOut } from '@/lib/venue/access';
import { activity, database, inventoryLock } from '@/lib/venue/db';
import { adoptLegacyTour } from '@/lib/venue/calendar-review';
import { setEvent } from '@/lib/venue/inventory';
import { publishedCalendar } from '@/lib/venue/published-calendar';
import { bookTour, BookingConflict, changeTourStatus, emailValid, uuidValid } from '@/lib/venue/operations';

const read = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const localDate = (s: string) => /^20\d\d-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(s);

export async function staffLogin(form: FormData) {
  if (!await signIn(String(form.get('secret')??''),read(form,'email'))) redirect('/operations?error=login');
  redirect('/operations');
}

export async function staffLogout(){await signOut();redirect('/operations');}
async function apply(action: () => Promise<unknown>, operation='update', ownerOnly=false) {
  const staff=await currentStaff();
  if(!staff)redirect('/operations');
  if(ownerOnly&&staff.role==='staff')redirect('/operations?error=permission');
  try {
    await action();
    await database()`insert into venue_staff_audit(actor,action) values (${staff.email},${operation})`;
  } catch (error) {
    redirect('/operations?error=' + (error instanceof BookingConflict ? 'conflict' : 'save'));
  }
  redirect('/operations?saved=1');
}

export async function saveEventWindow(form: FormData) {
  await apply(async () => {
    const candidateKey = read(form,'publishedWindow');
    const candidate = candidateKey ? publishedCalendar.windows.find(w => w.start + '/' + w.end === candidateKey) : undefined;
    if (candidateKey && !candidate) throw new Error('Unknown published window.');
    const startsAt = candidate ? candidate.start + 'T' + read(form,'startTime') : read(form,'start');
    const endsAt = candidate ? candidate.end + 'T' + read(form,'endTime') : read(form,'end');
    const expiresAt = read(form,'expiration') || null;
    const id = read(form,'id') || null;
    const cents = (value: string) => /^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(value)
      ? Math.round(Number(value) * 100) : NaN;
    const priceCents = cents(read(form,'price'));
    const deposit = read(form,'deposit');
    if (!localDate(startsAt) || !localDate(endsAt) || (expiresAt && !localDate(expiresAt)) ||
        (id && !uuidValid(id))) throw new Error('Invalid date or id.');
    const state = read(form,'state') as 'open' | 'held' | 'booked' | 'closed';
    return setEvent({ id, startsAt, endsAt, expiresAt, state, label: read(form,'label'), priceCents, depositCents: deposit ? cents(deposit) : null, published: read(form,'published') === 'yes',
      resources: form.getAll('resource').map(String), email: read(form,'email').toLowerCase() });
  },'saveEventWindow',true);
}

export async function saveTourHours(form: FormData) {
  await apply(async () => {
    const weekday = Number(read(form,'weekday'));
    const start = read(form,'start');
    const end = read(form,'end');
    const duration = Number(read(form,'duration'));
    const capacity = Number(read(form,'capacity') || '2');
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 ||
        !/^\d\d:\d\d$/.test(start) || !/^\d\d:\d\d$/.test(end) ||
        !Number.isInteger(duration) || duration < 15 || duration > 180 || ![1,2].includes(capacity)) throw new Error('Invalid tour hours.');
    return database().begin(async tx => {
      await inventoryLock(tx);
      await tx`insert into venue_tour_hours(weekday,start_time,end_time,duration_minutes,capacity)
        values (${weekday},${start},${end},${duration},${capacity})
        on conflict(weekday,start_time,end_time) do update set duration_minutes=excluded.duration_minutes,capacity=excluded.capacity`;
    });
  },'saveTourHours',true);
}

export async function removeTourHours(form: FormData) {
  await apply(async () => {
    const id = read(form,'id');
    if (!uuidValid(id)) throw new Error('Unknown tour schedule.');
    return database().begin(async tx => {
      await inventoryLock(tx);
      await tx`delete from venue_tour_hours where id=${id}`;
    });
  },'removeTourHours',true);
}

export async function staffBookTour(form: FormData) {
  await apply(async () => {
    const at = new Date(read(form,'slot'));
    const email = read(form,'email').toLowerCase();
    const requestId = read(form,'requestId');
    if (!Number.isFinite(+at) || !emailValid(email) || !uuidValid(requestId)) throw new Error('Invalid tour.');
    return bookTour({ at, email, name: read(form,'name').slice(0,120), requestId, source: 'staff', method: 'staff' });
  },'staffBookTour');
}

export async function resolveTour(form: FormData) {
  await apply(async () => {
    const id = read(form,'id');
    const status = read(form,'status');
    if (!uuidValid(id) || !['confirmed','canceled','attended','no_show'].includes(status)) throw new Error('Invalid outcome.');
    return changeTourStatus(id, status);
  },'resolveTour');
}

export async function approveFact(form: FormData) {
  await apply(async () => {
    const topic = read(form,'topic');
    const answer = read(form,'answer');
    if (!['general','tours','availability','pricing','lodging','capacity','policies'].includes(topic) ||
        answer.length < 3 || answer.length > 1200) throw new Error('Invalid answer.');
    return database().begin(async tx => {
      await tx`select pg_advisory_xact_lock(hashtext(${'horsehead-fact:' + topic})::bigint)`;
      const [version] = await tx<{ n: number }[]>`select coalesce(max(revision),0)+1 as n from venue_facts where topic=${topic}`;
      await tx`update venue_facts set enabled=false,updated_at=now() where topic=${topic} and enabled`;
      const [fact] = await tx<{ id: string }[]>`insert into venue_facts(topic,answer,revision)
        values (${topic},${answer},${version.n}) returning id`;
      await activity(tx, null, 'fact_approved', { factId: fact.id, topic, revision: version.n });
    });
  },'approveFact',true);
}

export async function resolveLead(form: FormData) {
  await apply(async () => {
    const id = read(form,'id');
    const stage = read(form,'stage');
    if (!uuidValid(id) || !['contacted','closed'].includes(stage)) throw new Error('Invalid lead status.');
    return database().begin(async tx => {
      const [lead] = await tx`update venue_leads set stage=case when stage in ('tour','booked') then stage else ${stage} end,
        touch_version=touch_version+1 where id=${id} returning id`;
      if (lead) await activity(tx, id, 'staff_' + stage);
    });
  },'resolveLead');
}

export async function retryJob(form: FormData) {
  await apply(async () => {
    const id = read(form,'id');
    if (!uuidValid(id)) throw new Error('Invalid job.');
    await database()`update venue_jobs set status='queued',attempts=0,due_at=now(),last_error=null
      where id=${id} and status='failed'`;
  },'retryJob');
}

export async function reconcileLegacyTour(form:FormData){
  await apply(async()=>{
    const key=read(form,'key');
    if(!/^venuex:[a-f0-9]{64}:tour:[a-f0-9]{64}$/.test(key))throw Error('Unknown imported appointment.');
    await adoptLegacyTour(key);
  },'reconcileLegacyTour',true);
}
