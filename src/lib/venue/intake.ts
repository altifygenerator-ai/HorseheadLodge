import type { Mail } from './graph';

export const sourceKeys = ['website','outlook','weddingwire','the-knot','eventective','zola','here-comes-the-guide','tripleseat','i-do-society','public-calendar','staff','legacy'] as const;
export type Source = (typeof sourceKeys)[number];
const valid = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254;
const providers = [
  ['weddingwire','HORSEHEAD_WEDDINGWIRE_SENDERS'],
  ['the-knot','HORSEHEAD_THE_KNOT_SENDERS'],
  ['eventective','HORSEHEAD_EVENTECTIVE_SENDERS'],
  ['zola','HORSEHEAD_ZOLA_SENDERS'],
  ['here-comes-the-guide','HORSEHEAD_HERE_COMES_THE_GUIDE_SENDERS'],
  ['tripleseat','HORSEHEAD_TRIPLESEAT_SENDERS'],
  ['i-do-society','HORSEHEAD_I_DO_SOCIETY_SENDERS'],
  ['website','HORSEHEAD_WEBSITE_FORM_SENDERS'],
] as const;
export function identifyMail(item: Mail, env: Record<string,string|undefined> = process.env): { source:Source; email:string; name:string } | null {
  const address = item.from?.emailAddress?.address?.trim().toLowerCase() ?? '';
  const reply = item.replyTo?.[0]?.emailAddress?.address?.trim().toLowerCase() ?? '';
  const mailbox = env.HORSEHEAD_GRAPH_MAILBOX?.toLowerCase();
  const automatic = item.internetMessageHeaders?.some(({name,value}) =>
    (name.toLowerCase() === 'auto-submitted' && value.trim().toLowerCase() !== 'no') ||
    (name.toLowerCase() === 'precedence' && ['bulk','junk','list'].includes(value.trim().toLowerCase())));
  if (item.isDraft || !valid(address) ||
      /\b(?:out of office|automatic reply|undeliverable|delivery status notification)\b/i.test(item.subject ?? '')) return null;
  const subject = item.subject?.trim() ?? '';
  const websiteSubject = /^New Contact from Horseheadlakelodge$/i.test(subject);
  const societySubject = /^\[NEW LEAD\] from your landing page with The I Do Society$/i.test(subject);
  const matched = providers.filter(([,key]) => env[key]?.toLowerCase().split(',').map(s => s.trim()).includes(address))
    .map(([source]) => source);
  // A specific subject is a classification hint, never authentication.
  const eligible = matched.filter(s => s==='website' ? websiteSubject : s==='i-do-society' ? societySubject : true);
  const source = eligible.length===1 ? eligible[0] : null;
  if (source) {
    if (!valid(reply) || reply===address || reply===mailbox) return {source,email:'',name:''};
    return {source,email:reply,name:item.replyTo?.[0]?.emailAddress?.name?.slice(0,120) ?? ''};
  }
  // Unknown marketplace traffic or a known notice without a verified sender must go to review, not the generic AI responder.
  const relay = address.endsWith('@member.theknot.com') ? 'the-knot' : address.endsWith('@reply.weddingwire.com') ? 'weddingwire' : null;
  const hinted = societySubject ? 'i-do-society' : websiteSubject ? 'website' : relay;
  if (hinted || matched.length) return {source:hinted ?? matched[0],email:'',name:''};
  if (address===mailbox || automatic || /^(?:no[-_.]?reply|mailer-daemon|postmaster|bounce)@/i.test(address)) return null;
  return {source:'outlook',email:address,name:item.from?.emailAddress?.name?.slice(0,120) ?? ''};
}
