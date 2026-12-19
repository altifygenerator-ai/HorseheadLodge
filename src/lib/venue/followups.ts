export const defaultFollowUpDays=[1,4,11,18,25,32,39] as const;
export function followUpDays(value=process.env.HORSEHEAD_FOLLOWUP_DAYS) {
  if(!value)return [...defaultFollowUpDays];
  return [...new Set(value.split(',').map(Number).filter(day=>Number.isInteger(day)&&day>0&&day<=45))].sort((a,b)=>a-b).slice(0,7);
}
export function followUpCopy(day:number, base:string) {
  const tour=base+'/tour-booking', dates=base+'/event-availability';
  if(day===1)return 'Just checking that our information came through. Would you like to see the lodge in person? '+tour;
  if(day===4)return 'Are you still looking for a venue? If you have a date, guest count or lodging question, let us know and we can help.';
  if(day===11)return 'Seeing the ceremony and reception areas in person can help with your plans. You can choose a tour here: '+tour;
  if(day===18)return 'If your guests need overnight accommodations, we can help you work through the options. Reply with your guest count and plans.';
  if(day===25)return 'If you have narrowed down your dates, you can check the lodge’s current listings here: '+dates+'. Availability can change until a date is confirmed.';
  if(day===32)return 'Are you still considering Horsehead Lake Lodge? We are happy to help with any remaining questions.';
  return 'We’ll close out our follow-ups for now. If you are still planning, you are welcome to reach out anytime.';
}
