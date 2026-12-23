import type { LeadFolderKey, Mail } from './graph';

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
// Shared provider metadata test: an ordinary Auto-Submitted: no header is not
// itself proof of automation. Unknown sender/recipient checks still apply.
export const isAutomaticMail=(item:Mail)=>Boolean(item.internetMessageHeaders?.some(({name,value})=>
  (name.trim().toLowerCase()==='auto-submitted'&&value.trim().toLowerCase()!=='no')||
  (name.trim().toLowerCase()==='precedence'&&['bulk','junk','list'].includes(value.trim().toLowerCase()))));
export function identifyMail(item: Mail, env: Record<string,string|undefined> = process.env): { source:Source; email:string; name:string } | null {
  const address = item.from?.emailAddress?.address?.trim().toLowerCase() ?? '';
  const reply = item.replyTo?.[0]?.emailAddress?.address?.trim().toLowerCase() ?? '';
  const mailbox = env.HORSEHEAD_GRAPH_MAILBOX?.toLowerCase();
  const automatic = isAutomaticMail(item);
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
    // Zola's vendor terms require keeping marketplace interactions on its
    // approved channels. Create a staff review, never an external reply.
    if (source==='zola') return {source,email:'',name:''};
    if (!valid(reply) || reply===address || reply===mailbox) return {source,email:'',name:''};
    return {source,email:reply,name:item.replyTo?.[0]?.emailAddress?.name?.slice(0,120) ?? ''};
  }
  // Unknown marketplace traffic or a known notice without a verified sender must go to review, not the generic AI responder.
  // Domain matches are review hints only, never a sender authorization.
  const domain=address.split('@').pop()??'';
  const knownDomains:ReadonlyArray<readonly [Source,string]>=[
    ['the-knot','theknot.com'],['weddingwire','weddingwire.com'],
    ['eventective','eventective.com'],['zola','zola.com'],
    ['here-comes-the-guide','herecomestheguide.com'],['tripleseat','tripleseat.com'],
    ['i-do-society','theidosociety.com'],
    ['outlook','weddingpro.com'], // shared platform; attribution needs review
  ];
  const marketplaceHint=knownDomains.find(([,suffix])=>domain===suffix||domain.endsWith('.'+suffix))?.[0]??null;
  const hinted = societySubject ? 'i-do-society' : websiteSubject ? 'website' : marketplaceHint;
  if (hinted || matched.length) return {source:hinted ?? matched[0],email:'',name:''};
  if (address===mailbox || automatic || /^(?:no[-_.]?reply|mailer-daemon|postmaster|bounce)@/i.test(address)) return null;
  return {source:'outlook',email:address,name:item.from?.emailAddress?.name?.slice(0,120) ?? ''};
}

/** Folder membership is a routing hint, not authorization to reply or contact a relay. */
export function identifyFolderMail(item:Mail,folder:LeadFolderKey,env:Record<string,string|undefined>=process.env){
  const identified=identifyMail(item,env);
  if(!identified)return null;
  const expected:Record<LeadFolderKey,readonly Source[]>={eventective:['eventective'],website:['website'],weddingpro:['the-knot','weddingwire']};
  if(expected[folder].includes(identified.source))return identified;
  // Any other recognized provider stays attributed but is routed to review. Generic traffic
  // takes the folder's source hint; WeddingPro must not be misattributed to either storefront.
  const source:Source=identified.source==='outlook'?(folder==='weddingpro'?'outlook':folder):identified.source;
  return {source,email:'',name:''};
}
