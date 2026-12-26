import {smsConsentAllowed} from '@/lib/venue/public-shadow-policy.mjs';
import Turnstile from '@/components/Turnstile';
import {turnstilePublic} from '@/lib/venue/turnstile.mjs';
import type { Metadata } from 'next';
import Link from 'next/link';
import { database } from '@/lib/venue/db';
import { verifiedPublicReceipt } from '@/lib/venue/public-receipt.mjs';
import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { entryEnabled, tourAvailability, tourTime } from '@/lib/venue/operations';
import { submitTour } from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Schedule a Venue Tour', robots: { index: false }, referrer: 'no-referrer' };

export default async function TourBooking({ searchParams }: { searchParams: Promise<{ scheduled?: string; error?: string; receipt?: string }> }) {
  if (!entryEnabled()) redirect('/contact');
  const query = await searchParams;
  const attempted = query.scheduled !== undefined;
  const receipt = await verifiedPublicReceipt(query.scheduled, query.receipt, async id =>
    (await database()`select 1 from venue_tours where request_id=${id} and source='direct'
      and status in ('scheduled','confirmed') and ends_at > now() limit 1`).length === 1);
  const verifiedConversion = receipt !== null && process.env.NEXT_PUBLIC_HORSEHEAD_GA4_ENABLED === 'true';

  // An unverified receipt must never hide an error behind a false success or auto-submit again.
  const slots = attempted ? [] : await tourAvailability().catch(() => []);
  return <section className="content-width venue-tool">
    <p className="section-label">Horsehead Lake Lodge</p>
    <h1>Schedule a venue tour</h1>
    {verifiedConversion&&<span hidden data-venue-conversion="tour_booked" data-venue-receipt={receipt}/>}
    {receipt ? <p role="status">Your tour is scheduled. Contact the lodge if you need to change it.</p> : attempted ?
      <><p role="alert">We could not verify that your tour is scheduled. Contact the lodge to check before submitting another request.</p><Link href="/contact">Contact the lodge</Link> · <Link href="/tour-booking">Return to tour scheduling</Link></> :
      slots.length ? <form action={submitTour} className="venue-form">
        {query.error && <p role="alert">{query.error === 'verification' ? 'Please complete a new security verification and retry.' : query.error === 'taken' ? 'That time is unavailable, or you already have a tour scheduled. Choose another time or contact the lodge.' : 'We couldn’t book that tour. Please check your details and try again.'}</p>}
        <input type="hidden" name="requestId" value={randomUUID()} />
        <label>Tour time<select name="slot" required defaultValue="">
          <option value="" disabled>Choose a time</option>
          {slots.map(slot => <option key={slot.starts_at.toISOString()} value={slot.starts_at.toISOString()}>{tourTime(slot.starts_at)}</option>)}
        </select></label>
        <label>Your name<input name="name" autoComplete="name" maxLength={120} required /></label>
        <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        {smsConsentAllowed() && <fieldset className="venue-checks"><legend>Optional text updates</legend>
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
