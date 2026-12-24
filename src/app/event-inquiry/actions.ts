'use server';
import {smsConsentAllowed} from '@/lib/venue/public-shadow-policy.mjs';
import {verifyTurnstile} from '@/lib/venue/turnstile.mjs';
import {offers,quote} from '@/lib/venue/offers';

import { claimSubmission } from '@/lib/venue/public-request';
import { normalizePhone } from '@/lib/venue/sms';
import { redirect } from 'next/navigation';
import { emailValid, entryEnabled, recordInquiry, uuidValid } from '@/lib/venue/operations';

export async function submitInquiry(form: FormData) {
  if (!entryEnabled()) redirect('/contact');
  const value = (name: string) => String(form.get(name) ?? '').trim();
  const id = value('requestId');
  const email = value('email').toLowerCase();
  const optedIn=smsConsentAllowed() && value('smsConsent')==='yes';
  const smsOptInPhone=optedIn?normalizePhone(value('phone')):null;
  const name = value('name');
  const body = value('message');
  const event = value('event');
  if (value('website')) redirect('/event-inquiry?sent=1');
  if ((optedIn&&!smsOptInPhone) || !uuidValid(id) || !emailValid(email) || !name || name.length > 120 || body.length < 5 || body.length > 3000 ||
      !['Wedding','Private event','Corporate event','Tour','Cabin stay','Other'].includes(event)) {
    redirect('/event-inquiry?error=details');
  }
  if (!await verifyTurnstile(process.env,'event_inquiry',form.get('cf-turnstile-response'))) redirect('/event-inquiry?error=verification');
  const [selected]=value('offer')?await offers(value('offer')).catch(()=>[]):[];
  if(value('offer')&&(!selected||quote(selected)!==value('quoted')))redirect('/event-inquiry?error=offer');
  try {
    if (!await claimSubmission(id, email, 'inquiry')) throw new Error('Too many requests.');
    await recordInquiry({ id: 'website:' + id, name, email, body: event + ' inquiry\n' + (selected?'Requested window '+quote(selected)+'\n':'') + body, source: 'website',
      smsOptInPhone:smsOptInPhone??undefined, subject: 'Your Horsehead Lake Lodge inquiry' });
  } catch {
    redirect('/event-inquiry?error=send');
  }
  redirect('/event-inquiry?sent=1&receipt='+encodeURIComponent(id));
}

