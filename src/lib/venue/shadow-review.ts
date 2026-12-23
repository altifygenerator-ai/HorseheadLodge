import {newestInquiry,explicitOptOut,suspectOptOut} from './inquiry-guide.ts';

// A provider footer or quoted older text is not verified guest intent. Any
// suppression-like language still blocks drafting until staff verifies it.
export function review(subject:string,body:string,address:string,replyCount:number,automatic:boolean,topics:readonly string[]=[]){
 const content=subject+' '+body;
 const hold=(decision:string)=>({decision,draft:null});
 if(suspectOptOut(content)){
  const fresh=newestInquiry(body);
  const trusted=Boolean(address&&replyCount===1&&!automatic&&fresh&&!/^\s*(fw|fwd):/i.test(subject));
  // Require an explicit request in current guest text and verified recipient,
  // otherwise keep the individual message on hold without labeling the
  // whole contact opted out based on a third-party footer.
  const direct=explicitOptOut(subject)||explicitOptOut(fresh);
  return hold(trusted&&direct?'Suppress contact':'Review contact preferences');
 }
 if(!address||replyCount!==1||automatic||!body.trim())return hold('Check sender in Outlook');
 if(topics.includes('escalate')||/(@|\.)(member\.theknot\.com|weddingwire\.com|eventective\.com|weddingpro\.com)$/i.test(address))return hold('Staff follow-up');
 if(/^\s*(re|fw|fwd):/i.test(subject)||/\b(booked|cancel|refund|invoice|deposit|payment|contract|complaint|change|reschedule|urgent|already)\b/i.test(content))return hold('Staff follow-up');
 if(topics.some(t=>['availability','pricing','policies','tours'].includes(t)))return hold('Verify details with staff');
 if(topics.length===1&&topics[0]==='capacity')return {decision:'Capacity draft',draft:'Thanks for thinking of Horsehead!'};
 if(/\b(cabin|lodging|stay)\b/i.test(content))return {decision:'Lodging draft',draft:'Thanks for reaching out to Horsehead! Which cabin and dates did you have in mind, and how many people will be staying?'}
 if(/\b(wedding|ceremony|reception|tour)\b/i.test(content))return {decision:'Venue draft',draft:'Thanks for thinking of Horsehead! Do you have a date or season in mind and a rough guest count? We can check the details with our team.'}
 return hold('Read inquiry');
}
