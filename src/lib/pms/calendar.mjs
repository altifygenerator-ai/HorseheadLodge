import {coexistenceRequested,coexistenceAllowed} from '../venue/public-shadow-policy.mjs';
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
 if(coexistenceRequested(env))return coexistenceAllowed(env);
 return env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration'
  || env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main'&&env.HHL_STAFF_DESK==='true'
     &&env.HORSEHEAD_SEND_MODE==='shadow'&&env.HORSEHEAD_SMS_MODE==='shadow'
     &&env.NEXT_PUBLIC_SITE_LIVE==='false'&&env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false'
     &&env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS==='false'&&!!env.DATABASE_URL&&(env.HORSEHEAD_STAFF_SECRET?.length||0)>=32;
}

// Owner configuration is available only for direct OTA imports in the
// isolated production staff desk, or for the existing approved preview.
// A form alone never provisions a connection; each URL requires an explicit
// verified-resource submission, and Hostaway is always import-only.
export function channelSourceEditAllowed(provider,env=process.env) {
 if(coexistenceRequested(env)||!['Airbnb','Vrbo','Find A Place'].includes(provider))return false;
 if(env.VERCEL_ENV==='preview')return pinnedCalendarReadAllowed(env);
 return ['Airbnb','Vrbo'].includes(provider)&&pinnedCalendarReadAllowed(env);
}

// Hostaway is the same source as the historical native snapshot, not a second
// reservation. Keep the live full source in the ledger, but only display
// its uncovered nights as additional blocks. Never remove a historical block
// merely because it disappeared from an external feed.
export function transitionOverlay(rows,known,start,end){
 if(!validDay(start)||!validDay(end)||end<=start||end>step(start,32))throw Error('Invalid overlay period');
 const units=[...new Set(rows.map(r=>r.resource_id))];const output=[];
 for(const resource_id of units){
  const src=rows.filter(r=>r.resource_id===resource_id),prior=known.filter(r=>r.resource_id===resource_id);
  let first=null;
  for(let d=start;d<=end;d=step(d,1)){
   const covered=d<end&&src.some(r=>r.first_day<=d&&d<r.last_day)&&!prior.some(r=>r.first_day<=d&&d<r.last_day);
   if(covered&&!first)first=d;
   else if(!covered&&first){output.push({resource_id,first_day:first,last_day:d,status:'Hostaway'});first=null;}
  }
 }
 return output;
}
