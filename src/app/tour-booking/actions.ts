'use server';
import {smsConsentAllowed} from '@/lib/venue/public-shadow-policy.mjs';
import {verifyTurnstile} from '@/lib/venue/turnstile.mjs';

import { normalizePhone } from '@/lib/venue/sms';
import { redirect } from 'next/navigation';
import { claimSubmission } from '@/lib/venue/public-request';
import { bookTour, BookingConflict, emailValid, entryEnabled, uuidValid } from '@/lib/venue/operations';

export async function submitTour(form: FormData) {
  if (!entryEnabled()) redirect('/contact');
  const value = (name: string) => String(form.get(name) ?? '').trim();
  const requestId = value('requestId');
  const email = value('email').toLowerCase();
  const optedIn=smsConsentAllowed() && value('smsConsent')==='yes';
  const smsOptInPhone=optedIn?normalizePhone(value('phone')):null;
  const name = value('name');
  const at = new Date(value('slot'));
  if (value('website')) redirect('/tour-booking?error=booking');
  if ((optedIn&&!smsOptInPhone) || !uuidValid(requestId) || !emailValid(email) || !name || name.length > 120 || !Number.isFinite(+at)) {
    redirect('/tour-booking?error=details');
  }
  if (!await verifyTurnstile(process.env,'tour_booking',form.get('cf-turnstile-response'))) redirect('/tour-booking?error=verification');
  try {
    if (!await claimSubmission(requestId, email, 'tour')) throw new Error('Too many requests.');
    await bookTour({ at, email, name, requestId, source: 'direct', method: 'website', smsOptInPhone:smsOptInPhone??undefined });
  } catch (error) {
    redirect('/tour-booking?error=' + (error instanceof BookingConflict ? 'taken' : 'booking'));
  }
  redirect('/tour-booking?scheduled=1&receipt='+encodeURIComponent(requestId));
}
