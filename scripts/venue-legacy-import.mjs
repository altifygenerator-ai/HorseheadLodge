import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import postgres from 'postgres';

const [mode, leadsPath, toursPath] = process.argv.slice(2);
if (!['--check','--apply'].includes(mode) || !leadsPath || !toursPath || !process.env.DATABASE_URL) {
  throw Error('Set DATABASE_URL; usage: npm run venue:legacy-import -- --check|--apply CRM_Staging.jsonl Verified_Upcoming_Tours.csv');
}
// RFC 4180 CSV: preserve embedded commas/newlines/quoted fields; reject malformed input.
function csv(text) {
  const rows=[]; let row=[], cell='', quoted=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(quoted) { if(c==='"' && text[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c; }
    else if(c==='"' && !cell)quoted=true;
    else if(c===','){row.push(cell);cell='';}
    else if(c==='\n'){row.push(cell.replace(/\r$/,''));if(row.some(Boolean))rows.push(row);row=[];cell='';}
    else cell+=c;
  }
  if(quoted)throw Error('Unclosed CSV quote');
  if(row.length||cell){row.push(cell);rows.push(row);}
  const header=rows.shift();
  if(!header || new Set(header).size!==header.length || rows.some(r=>r.length!==header.length))throw Error('Invalid CSV shape');
  return rows.map(r=>Object.fromEntries(header.map((h,i)=>[h,r[i]])));
}
const leadsText=await readFile(leadsPath,'utf8'), toursText=await readFile(toursPath,'utf8');
const snapshot='venuex:'+createHash('sha256').update(leadsText).update('\0').update(toursText).digest('hex');
const leads=leadsText.split(/\r?\n/).filter(Boolean).map(JSON.parse);
const tours=csv(toursText.replace(/^\uFEFF/,''));
const nullable=v=>typeof v==='string' && v.trim() && !['n/a','none','null','-'].includes(v.trim().toLowerCase()) ? v.trim() : null;
const email=v=>{const e=nullable(v)?.toLowerCase();return e&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)&&e.length<=254?e:null;};
const day=v=>v===null||v===''||typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00Z'))&&new Date(v+'T00:00Z').toISOString().slice(0,10)===v;
const time=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
if(!leads.length||leads.length>100000||tours.length>5000||leads.some(r=>r.outbound_allowed!==false||r.import_mode!=='historical_review_only'||!Number.isInteger(r.legacy_row)||r.legacy_row<1||!day(r.inquiry_date_local)||!day(r.appointment_date_local)))throw Error('Invalid historical staging file.');
const keys=new Set(leads.map(r=>r.legacy_row));if(keys.size!==leads.length)throw Error('Duplicate historical row number.');
for(const t of tours)if(!day(t.date)||!t.date||!time(t.start_local)||!time(t.end_local)||t.start_local>=t.end_local||t.timezone!=='America/Chicago'||t.calendar_observed!=='True'||t.matched_crm_record!=='True'||t.crm_status!=='Scheduled'||!nullable(t.calendar_title_name))throw Error('Tour not verified for staging.');
// Snapshot keys deliberately do not merge different exports, which need staff reconciliation.
const sql=postgres(process.env.DATABASE_URL,{max:1,prepare:false});
const rollback=Symbol();let imported=0,scheduled=0;
try {
 await sql.begin(async tx=>{
   await tx`select pg_advisory_xact_lock(7649861)`;
   for(const r of leads){
     const key=snapshot+':lead:'+r.legacy_row;
     const inserted=await tx`insert into venue_legacy_leads(legacy_key,snapshot,row_no,name,email,phone_raw,email_is_marketplace_relay,source_raw,stage_raw,salesperson_raw,inquiry_date,appointment_date,appointment_outcome_raw,event_type_raw,budget_raw,booked_date_unverified,event_date_unverified)
     values (${key},${snapshot},${r.legacy_row},${nullable(r.name)},${email(r.email)},${nullable(r.phone_raw)},${r.email_is_marketplace_relay===true},${nullable(r.source_raw)},${nullable(r.stage_raw)},${nullable(r.salesperson_raw)},${r.inquiry_date_local||null},${r.appointment_date_local||null},${nullable(r.appointment_outcome_raw)},${nullable(r.event_type_raw)},${nullable(r.budget_raw)},${nullable(r.legacy_booked_date_unverified)},${nullable(r.legacy_event_date)}) on conflict(legacy_key) do nothing returning legacy_key`;
     imported+=inserted.length;
   }
   for(const t of tours){
     const key=snapshot+':tour:'+createHash('sha256').update([t.date,t.start_local,t.end_local,t.calendar_title_name.trim().toLowerCase()].join('\0')).digest('hex');
     const inserted=await tx`insert into venue_legacy_tours(legacy_key,snapshot,name,email,phone_raw,source_raw,starts_at,ends_at)
       values(${key},${snapshot},${t.calendar_title_name},${email(t.email)},${nullable(t.phone)},${nullable(t.source)},${t.date+'T'+t.start_local}::timestamp at time zone 'America/Chicago',${t.date+'T'+t.end_local}::timestamp at time zone 'America/Chicago')
       on conflict(legacy_key) do nothing returning legacy_key`;
     scheduled+=inserted.length;
   }
   if(mode==='--check')throw rollback;
 });
}catch(e){if(e!==rollback)throw e;}finally{await sql.end();}
console.log(JSON.stringify({mode,records:leads.length,tours:tours.length,newLegacyLeads:imported,newLegacyTours:scheduled,outboundJobs:0,applied:mode==='--apply'}));
