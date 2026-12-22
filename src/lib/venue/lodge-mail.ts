export const subjects={
 confirmation:'Confirm your email',recovery:'Reset your password',passwordChanged:'Your password changed',checkin:'Check-in instructions',wedding:'Your wedding reservation',weddingFollowup:'After your visit',newLead:'New wedding inquiry',newStay:'New lodging reservation',staffTour:'Upcoming tour',calendarConflict:'Calendar conflict',paymentFailed:'Payment needs attention',
 inquiry:'Your inquiry',followup:'Your plans at Horsehead',tour:'Your tour',tourChange:'Tour update',tourReminder:'Tour reminder',tourCancel:'Tour cancellation',
 quote:'Your event proposal',contract:'Contract for review',invoice:'Your invoice',payment:'Payment request',deposit:'Deposit receipt',receipt:'Payment receipt',balance:'Balance reminder',
 booking:'Your reservation',change:'Reservation update',arrival:'Before you arrive',checkout:'Checking out',cancellation:'Cancellation details',refund:'Refund update',
 thanks:'Thank you for visiting',assignment:'New assignment',escalation:'Staff review requested',alert:'Operations alert',invite:'Your staff invitation',security:'Account security update'
} as const;
const escapeHtml=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
export function renderLodgeMail(kind:keyof typeof subjects,copy:string){
 if(!Object.hasOwn(subjects,kind)||!copy.trim()||copy.length>12000||/\{\{|\}\}/.test(copy))throw Error('Check template and required fields');
 const title=subjects[kind],personal=kind==='inquiry'||kind==='followup';
 const signature='Horsehead Lake Lodge & Event Center';
 const contact='Clarksville, Arkansas · (479) 214-0218';
 const subject=title+' | Horsehead Lake Lodge';
 const text=[copy.trim(),signature,contact,'contact@horseheadlakelodge.com','https://horseheadlakelodge.com'].join('\n\n');
 const html=`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#f7f5ef;color:#223932">
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
 <div style="max-width:580px;background:#fff;text-align:left;padding:24px;border-top:4px solid #344f43">
 <a href="https://horseheadlakelodge.com" style="display:block;color:#344f43;text-decoration:none;font:normal 27px Georgia,serif;margin-bottom:20px">Horsehead Lake Lodge<br><span style="font:12px Arial,sans-serif;letter-spacing:2px">CLARKSVILLE, ARKANSAS</span></a>
 ${personal?'':'<h1 style="font:normal 26px Georgia,serif">'+escapeHtml(title)+'</h1>'}
 <p style="font:16px/1.6 Arial,sans-serif">${escapeHtml(copy.trim()).replace(/\r?\n/g,'<br>')}</p>
 ${kind==='invite'?'<p><a href="https://horseheadlodge.vercel.app/operations/setup" style="display:inline-block;background:#344f43;color:white;font:16px Arial,sans-serif;padding:12px 18px;text-decoration:none">Set up staff login</a></p>':''}
 <p style="font:19px Georgia,serif;color:#344f43">${escapeHtml(signature)}<br><span style="font:14px Arial,sans-serif">${contact}<br><a style="color:#505640" href="mailto:contact@horseheadlakelodge.com">contact@horseheadlakelodge.com</a></span></p>
 </div></td></tr></table></body></html>`;
 return {subject,text,html,version:2};
}
