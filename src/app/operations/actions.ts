'use server';
import {coexistenceRequested} from '@/lib/venue/public-shadow-policy.mjs';

import { redirect } from 'next/navigation';
import { currentStaff, signOut } from '@/lib/venue/access';
import { activity, database, inventoryLock } from '@/lib/venue/db';
import { adoptLegacyTour } from '@/lib/venue/calendar-review';
import { bookTour, BookingConflict, changeTourStatus, emailValid, uuidValid } from '@/lib/venue/operations';

const read = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const localDate = (s: string) => /^20\d\d-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(s);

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

export async function saveEventWindow(_form: FormData) {
  const staff=await currentStaff();
  if(!staff) redirect('/operations');
  redirect('/operations?error=calendar_read_only');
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
    const staffPhone=read(form,'phone'),staffNotes=read(form,'notes'),name=read(form,'name');
    if(!name||name.length>120||staffPhone.length>40||staffNotes.length>1000)throw new Error('Invalid tour details.');
    return bookTour({ at, email, name, staffPhone,staffNotes, requestId, source: 'staff', method: 'staff' });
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
  },'resolveLead',true);
}

export async function retryJob(form: FormData) {
  if(coexistenceRequested())redirect('/operations');
  await apply(async () => {
    const id = read(form,'id');
    if (!uuidValid(id)) throw new Error('Invalid job.');
    await database()`update venue_jobs set status='queued',attempts=0,due_at=now(),last_error=null
      where id=${id} and status='failed'`;
  },'retryJob',true);
}

export async function reconcileLegacyTour(form:FormData){
  await apply(async()=>{
    const key=read(form,'key');
    if(!/^venuex:[a-f0-9]{64}:tour:[a-f0-9]{64}$/.test(key))throw Error('Unknown imported appointment.');
    await adoptLegacyTour(key);
  },'reconcileLegacyTour',true);
}

