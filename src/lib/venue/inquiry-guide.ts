export function newestInquiry(body:string){
 return body.replace(/\r/g,'').split(/(?:^|\n)\s*(?:>+|from:\s|[- ]{2,}original message|on [^\n]{1,250} wrote:)|\bon (?:mon|tue|wed|thu|fri|sat|sun)[a-z]*, [\s\S]{1,220}?wrote:/i)[0].trim().slice(0,3500);
}
export function reviewReason(q:string){
 if(/\b(stop|unsubscribe|remove me|no longer interested|not interested|do not contact|don.t contact|booked (another|elsewhere)|already booked|found (another|a) venue|no thanks)\b/i.test(q)) return 'Do not follow up. Review the guest’s contact preferences.';
 if(/\b(invoices?|payments?|card|balance|paid|wire transfer|refunds?|bank|contract|dispute|cancell?ing|cancelled|canceled|reschedul\w*|complaint|discount|exception|signed|change our date)\b/i.test(q))return 'Personal review needed. Check the agreement and conversation before responding.';
 if(/\b(auto(matic)? reply|out of office|undeliverable|delivery failure|do not reply|venuex)\b/i.test(q))return 'Check the original sender and message in Outlook before replying.';
 return '';
}
export function planInquiry(q:string){
 const wedding=/\b(wedding|engaged|engagement|fianc[ée]|bride|groom|married|marry|elopement)\b/i.test(q);
 const date=/\b(?:20\d\d|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may\s+\d+|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|tomorrow|today|next week)\b|\b\d{1,2}[/-]\d{1,2}\b/i.test(q);
 const size=/\b\d{1,4}\s*(?:guests?|people|attendees|persons?|ppl|adults?)\b|\b(?:guest count|number of guests|party of)\D{0,8}\d+/i.test(q);
 return {wedding,date,size};
}
export function draftCopy(q:string,topics:string[],facts:{topic:string;answer:string}[],first:boolean){
 const {wedding,date,size}=planInquiry(q);
 const tour=topics.includes('tours'),check=topics.includes('availability')||date;
 const parts:string[]=[];
 if(first)parts.push(wedding&&/\b(engaged|our wedding|my wedding|getting married)\b/i.test(q)?'Congratulations! Thanks for considering Horsehead Lake Lodge for your wedding.':'Thanks for reaching out to Horsehead Lake Lodge!');
 else parts.push('Thanks for getting back to us!');
 for(const f of facts){
   if(!topics.includes(f.topic)||!['general','pricing','capacity','lodging'].includes(f.topic))continue;
   if(f.topic==='pricing'&&(check||!wedding))continue;
   if(f.topic==='general'&&!/\b(address|where|location|directions)\b/i.test(q))continue;
   const answer=f.answer.split(/(?: Tell us | Let us know )/)[0];
   if(answer)parts.push(answer);
 }
 if(check&&!tour)parts.push('We’ll check the calendar and confirm availability and pricing with you before you make plans.');
 if(topics.includes('policies'))parts.push('We’ll check the venue rules for your request and get back to you.');
 if(!tour&&(wedding||check||topics.includes('pricing'))){
   const need=[!date&&'your preferred dates',!size&&'an approximate guest count'].filter(Boolean);
   if(need.length)parts.push('Could you share '+need.join(' and ')+'?');
 }
 if(!wedding&&topics.includes('pricing')&&!check)parts.push('Which event package or cabin are you interested in?');
 if(tour)parts.push('We’d love to show you around the lodge in person. '+(date?'What time would work best for your visit?':'What day and time would work best for your visit?')+' We’ll check the tour schedule and confirm with you.');
 else if(wedding&&first)parts.push('If you’d like to see the ceremony and reception spaces in person, we can help arrange a tour.');
 if(parts.length===1&&first&&/new contact from horseheadlakelodge/i.test(q))parts.push('What kind of event or stay are you planning?');
 if(parts.length===1)return '';
 return [...parts,'The Horsehead Lake Lodge team'].join('\n\n');
}