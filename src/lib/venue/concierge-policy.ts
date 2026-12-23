// No model sees raw messages, names, addresses, amounts or booking identifiers.
// The model only classifies a closed set of words; deterministic screening
// retains explicit dates and escalation signals locally.
const terms = new Set('how much many does it cost what is the price fees rates package packages wedding weekend ceremony reception event guests people capacity fit accommodate accommodations accommodation sleep sleeps stay staying overnight lodging cabins cabin glamping hotel rooms tour tours visit viewing appointment walkthrough see look around schedule book open openings availability available dates date when where located address catering cater alcohol food vendors pets pet rain deposit policy policies rules can we could would like to come by take a for and bring allowed outside indoor outdoor venue hall'.split(' '));
export function classifierVocabulary(message:string) {
 return (message.toLowerCase().match(/[a-z]+/g)||[]).filter(w=>terms.has(w)).slice(0,70).join(' ');
}
export type DraftProvenance='sent'|'internal_or_form'|'provider_notice'|'external_unverified'|'unknown';
export function draftGate(context:{
 side:string; provenance:DraftProvenance|string|null; verified:boolean;
 suppressed:boolean; contactReview:boolean; threadStop:string|null; capturedDecision:string|null;
}) {
 if(context.side!=='Received'||context.provenance==='sent')return 'A reply is already recorded. Check Sent Items before following up.';
 if(context.suppressed||context.capturedDecision==='Suppress contact')return 'Do not follow up. Review the guest’s contact preferences.';
 if(context.contactReview||context.capturedDecision==='Review contact preferences')return 'Review the contact preferences in Outlook before preparing a response.';
 if(context.threadStop&&/staff replied|reply recorded|already replied|sent reply/i.test(context.threadStop))return 'A later reply is recorded in Outlook. Refresh the conversation before drafting.';
 if(!context.verified) {
  if(context.provenance==='provider_notice')return 'This is a marketplace or system-style message, not verified guest authorship. Check the original inquiry and recipient in Outlook first.';
  if(context.provenance==='internal_or_form')return 'This message is from a lodge-domain sender or form. Do not attribute it to a staff member or automation without checking the original email.';
  return 'Verify the current guest sender, recipient and conversation in Outlook before preparing a draft.';
 }
 return '';
}
