export function validDay(d){
 return typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
}
// Local date keys represent whole nights. UTC arithmetic keeps dates stable through DST.
export function step(d,n){
 const date=new Date(d+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+n);return date.toISOString().slice(0,10);
}
export function span(day,view){
 if(!validDay(day)||!['day','week','month'].includes(view))throw Error('Invalid date range');
 const start=view==='month'?day.slice(0,7)+'-01':view==='week'?step(day,-new Date(day).getUTCDay()):day;
 const end=view==='month'?step(start,32).slice(0,7)+'-01':step(start,view==='week'?7:1);
 const days=[];for(let d=start;d<end;d=step(d,1))days.push(d);
 return {days,start,end,prev:step(start,-1)};
}
export function validBlock(start,end,ids){
 return validDay(start)&&validDay(end)&&start<end&&end<=step(start,31)&&Array.isArray(ids)&&ids.length>0&&ids.length<=7&&new Set(ids).size===ids.length&&ids.every(id=>typeof id==='string'&&/^[a-z0-9-]{1,50}$/.test(id));
}

// Existing pinned external feeds may be refreshed into the private PMS in the
// isolated production staff desk. Editing source URLs stays preview-only.
export function pinnedCalendarReadAllowed(env=process.env) {
 return env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration'
  || env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main'&&env.HHL_STAFF_DESK==='true'
     &&env.HORSEHEAD_SEND_MODE==='shadow'&&env.HORSEHEAD_SMS_MODE==='shadow'
     &&env.NEXT_PUBLIC_SITE_LIVE==='false'&&env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false'
     &&env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS==='false'&&!!env.DATABASE_URL&&(env.HORSEHEAD_STAFF_SECRET?.length||0)>=32;
}
