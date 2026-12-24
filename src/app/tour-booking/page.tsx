import Turnstile from '@/components/Turnstile';
import {turnstilePublic} from '@/lib/venue/turnstile.mjs';
import type { Metadata } from 'next';
import Link from 'next/link';
import { database } from '@/lib/venue/db';
import { uuidValid } from '@/lib/venue/operations';
import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { entryEnabled, tourAvailability, tourTime } from '@/lib/venue/operations';
import { submitTour } from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Schedule a Venue Tour', robots: { index: false } };

export default async function TourBooking({ searchParams }: { searchParams: Promise<{ scheduled?: string; error?: string; receipt?: string }> }) {
  if (!entryEnabled()) redirect('/contact');
  const query = await searchParams;
  const receipt=query.receipt??'';
  const verifiedConversion=Boolean(query.scheduled && process.env.NEXT_PUBLIC_HORSEHEAD_GA4_ENABLED==='true' && uuidValid(receipt) &&
    (await database()`select 1 from venue_tours where request_id=${receipt} limit 1`).length);

  const slots = query.scheduled ? [] : await tourAvailability().catch(() => []);
  return <section className="content-width venue-tool">
    <p className="section-label">Horsehead Lake Lodge</p>
    <h1>Schedule a venue tour</h1>
    {verifiedConversion&&<span hidden data-venue-conversion="tour_booked" data-venue-receipt={receipt}/>}
    {query.scheduled ? <p role="status">Your tour is scheduled. Look for a confirmation by email.</p> :
      slots.length ? <form action={submitTour} className="venue-form">
        {query.error && <p role="alert">{query.error === 'verification' ? 'Please complete a new security verification and retry.' : query.error === 'taken' ? 'That time is unavailable, or you already have a tour scheduled. Choose another time or contact the lodge.' : 'We couldn’t book that tour. Please check your details and try again.'}</p>}
        <input type="hidden" name="requestId" value={randomUUID()} />
        <label>Tour time<select name="slot" required defaultValue="">
          <option value="" disabled>Choose a time</option>
          {slots.map(slot => <option key={slot.starts_at.toISOString()} value={slot.starts_at.toISOString()}>{tourTime(slot.starts_at)}</option>)}
        </select></label>
        <label>Your name<input name="name" autoComplete="name" maxLength={120} required /></label>
        <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        {process.env.HORSEHEAD_SMS_CONSENT_FORM_ENABLED==='true' && <fieldset className="venue-checks"><legend>Optional text updates</legend>
          <label>Mobile number<input type="tel" name="phone" autoComplete="tel" /></label>
          <label><input type="checkbox" name="smsConsent" value="yes" /> I agree to receive text messages from Horsehead Lake Lodge about my inquiry and tour, including follow-ups. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not required to inquire or book.</label>
        </fieldset>}
        <label hidden>Website<input tabIndex={-1} name="website" autoComplete="off" /></label>
        <Turnstile settings={turnstilePublic(process.env)} action="tour_booking"/>
        <button className="button button-dark">Book tour</button>
      </form> :
        <p>There are no tour times to show right now. <Link href="/event-inquiry">Ask the lodge about a visit.</Link></p>}
  </section>;
}
