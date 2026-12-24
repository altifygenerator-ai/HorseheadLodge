import {smsConsentAllowed} from '@/lib/venue/public-shadow-policy.mjs';
import Turnstile from '@/components/Turnstile';
import {turnstilePublic} from '@/lib/venue/turnstile.mjs';
import {offers,quote} from '@/lib/venue/offers';
import type { Metadata } from 'next';
import { database } from '@/lib/venue/db';
import { verifiedPublicReceipt } from '@/lib/venue/public-receipt.mjs';
import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { entryEnabled } from '@/lib/venue/operations';
import { submitInquiry } from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Ask About an Event', robots: { index: false }, referrer: 'no-referrer' };

export default async function EventInquiry({ searchParams }: { searchParams: Promise<{ offer?:string; error?: string; sent?: string; receipt?: string }> }) {
  if (!entryEnabled()) redirect('/contact');
  const query = await searchParams;
  const attempted = query.sent !== undefined;
  const [selection]=!attempted&&query.offer?await offers(query.offer).catch(()=>[]):[];
  const receipt = await verifiedPublicReceipt(query.sent, query.receipt, async id =>
    (await database()`select 1 from venue_messages where external_id=${'website:'+id} and source='website' limit 1`).length === 1);
  const verifiedConversion = receipt !== null && process.env.NEXT_PUBLIC_HORSEHEAD_GA4_ENABLED === 'true';

  return <section className="content-width venue-tool">
    <p className="section-label">Horsehead Lake Lodge</p>
    <h1>Ask about your event</h1>
    {verifiedConversion&&<span hidden data-venue-conversion="lead_form_submit" data-venue-receipt={receipt}/>}
    {receipt ? <p role="status">We received your inquiry. The lodge will review it.</p> : attempted ?
      <><p role="alert">We could not verify that your inquiry was received. Contact the lodge to check before submitting another request.</p><Link href="/contact">Contact the lodge</Link> · <Link href="/event-inquiry">Return to inquiry form</Link></> :
      <form action={submitInquiry} className="venue-form">
        {selection?<><p>{quote(selection)} · Request only</p><input type="hidden" name="offer" value={selection.id}/><input type="hidden" name="quoted" value={quote(selection)}/></>:(query.offer||query.error==='offer')?<p role="alert">These dates or rates have changed. <a href="/event-availability">Check the calendar</a> or send a general inquiry.</p>:null}
        {query.error && <p role="alert">{query.error === 'verification' ? 'Please complete a new security verification and retry.' : query.error === 'details' ? 'Check your contact information and message.' : 'We couldn’t send your inquiry. Please try again or contact the lodge directly.'}</p>}
        <input type="hidden" name="requestId" value={randomUUID()} />
        <label>Your name<input name="name" autoComplete="name" maxLength={120} required /></label>
        <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        <label>What are you planning?
          <select name="event" defaultValue="Wedding">
            {['Wedding','Private event','Corporate event','Tour','Cabin stay','Other'].map(event => <option key={event}>{event}</option>)}
          </select>
        </label>
        <label>Tell us about your plans<textarea name="message" rows={5} minLength={5} maxLength={3000} required /></label>
        {smsConsentAllowed() && <fieldset className="venue-checks"><legend>Optional text updates</legend>
          <label>Mobile number<input type="tel" name="phone" autoComplete="tel" /></label>
          <label><input type="checkbox" name="smsConsent" value="yes" /> I agree to receive text messages from Horsehead Lake Lodge about my inquiry and tour, including follow-ups. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not required to inquire or book.</label>
        </fieldset>}
        <label hidden>Website<input tabIndex={-1} name="website" autoComplete="off" /></label>
        <Turnstile settings={turnstilePublic(process.env)} action="event_inquiry"/>
        <button className="button button-dark">Send inquiry</button>
      </form>}
  </section>;
}

