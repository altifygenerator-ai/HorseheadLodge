import {createHash} from 'node:crypto';
export const transitionProvider='Hostaway';
export const providers=['Airbnb','Vrbo','Find A Place',transitionProvider];
export function validFeed(provider:string,input:string){
 const targets:Record<string,string[]>={
 Airbnb:['airbnb.com','www.airbnb.com'],Vrbo:['www.vrbo.com','vrbo.com','www.homeaway.com','ical.vrbo.com','www.vrbo.com.au'],
 'Find A Place':['findaplacebooking.com','www.findaplacebooking.com'],
 Hostaway:['ical.hostaway.com']};
 const url=new URL(input);
 if(url.protocol!=='https:'||!targets[provider]?.includes(url.hostname)||url.username||url.password||url.port||url.hash||!/(ical|\.ics|calendar)/i.test(url.pathname)||input.length>2048)throw Error('Invalid calendar address');
 return url;
}
function day(x:string){
 if(!/^20\d{6}$/.test(x))throw Error('Expected a full-day event');
 const iso=x.slice(0,4)+'-'+x.slice(4,6)+'-'+x.slice(6);
 if(new Date(iso).toISOString().slice(0,10)!==iso)throw Error('Date');
 return iso;
}
export function parseCalendar(raw:string){
 const lines=raw.trim().replace(/\r?\n[ \t]/g,'').split(/\r?\n/);
 if(lines[0]!=='BEGIN:VCALENDAR'||lines.at(-1)!=='END:VCALENDAR'||!lines.includes('VERSION:2.0'))throw Error('Calendar incomplete');
 const rows=new Map<string,{uid:string;start:string;end:string}>();
 let event:Map<string,string>|null=null;
 for(const line of lines){
  if(line==='BEGIN:VEVENT'){if(event)throw Error('Nested');event=new Map();continue}
  if(line==='END:VEVENT'){
   if(!event)throw Error('Missing start');
   const id=event.get('UID'),skip=event.get('STATUS')==='CANCELLED'||event.get('TRANSP')==='TRANSPARENT';
   if(!id)throw Error('Missing identifier');
   if(!skip&&!id.endsWith('@horsehead-pms')){
    const start=day(event.get('DTSTART')||''),end=day(event.get('DTEND')||'');
    const uid=createHash('sha256').update(id).digest('hex');
    if(end<=start||rows.has(uid)||rows.size>=3000)throw Error('Invalid range');
    rows.set(uid,{uid,start,end});
   }
   event=null;continue
  }
  if(event){
   const pos=line.indexOf(':'),key=line.slice(0,pos).split(';')[0].toUpperCase();
   if(['RRULE','RDATE','RECURRENCE-ID','EXDATE'].includes(key))throw Error('Recurrence needs review');
   if(['UID','DTSTART','DTEND','STATUS','TRANSP'].includes(key)){
    if(pos<1||event.has(key))throw Error('Invalid component');
    event.set(key,line.slice(pos+1));
   }
  }
 }
 if(event)throw Error('Incomplete event');
 return [...rows.values()];
}
export function exportCalendar(rows:{uid:string;start:string;end:string}[]){
 const stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
 return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Horsehead//Lodge//EN','CALSCALE:GREGORIAN',...rows.flatMap(r=>['BEGIN:VEVENT','UID:'+createHash('sha256').update(r.uid).digest('hex').slice(0,40)+'@horsehead-pms','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+r.start.replaceAll('-',''),'DTEND;VALUE=DATE:'+r.end.replaceAll('-',''),'SUMMARY:Unavailable','END:VEVENT']),'END:VCALENDAR',''].join('\r\n');
}
