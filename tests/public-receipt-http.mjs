import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';

const db = new URL(process.env.DATABASE_URL || 'http://invalid');
assert.equal(db.hostname, '127.0.0.1');
assert.equal(db.pathname, '/venue_receipt_fixture');
assert.equal(process.env.HORSEHEAD_DISPOSABLE_TEST, 'true');
assert.equal(process.env.NEXT_PUBLIC_SITE_LIVE, 'false');
assert.equal(process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE, 'true');
assert.equal(process.env.HORSEHEAD_SEND_MODE, 'shadow');
assert.equal(process.env.HORSEHEAD_SMS_MODE, 'shadow');
assert.equal(process.env.NEXT_PUBLIC_HORSEHEAD_GA4_ENABLED, 'false');
const sql = postgres(process.env.DATABASE_URL, {max:1,prepare:false});
const origin = 'http://127.0.0.1:3220';
const request = path => fetch(origin + path, {redirect:'manual',signal:AbortSignal.timeout(10000)});
let server;
const pause = ms => new Promise(r=>setTimeout(r,ms));
const affirmative={tour:'Your tour is scheduled. Contact the lodge',inquiry:'We received your inquiry. The lodge will review it.'};
const negative={tour:'We could not verify that your tour is scheduled.',inquiry:'We could not verify that your inquiry was received.'};
async function verify(path,kind,expected){
 const r=await request(path);assert.equal(r.status,200);
 const html=await r.text();
 assert.ok(html.includes(expected?affirmative[kind]:negative[kind]),path);
 assert.ok(!html.includes(expected?negative[kind]:affirmative[kind]),'False success or wrong warning '+path);
 assert.ok(!html.includes('data-venue-conversion='),'GA4 disabled, no conversion marker');
 assert.ok(!html.includes('receipt-test@example.invalid'),'Do not reveal guest data');
}
async function main(){
 assert.equal((await sql`select count(*)::int n from venue_leads`)[0].n,0,'Fixture must be empty');
 const [lead]=await sql`insert into venue_leads(email,name,first_source)
  values('receipt-test@example.invalid','Synthetic guest','website') returning id`;
 const inquiry=randomUUID(),wrongInquiry=randomUUID(),active=randomUUID(),canceled=randomUUID(),stale=randomUUID(),agent=randomUUID();
 await sql`insert into venue_messages(external_id,lead_id,source,body,subject) values
  (${'website:'+inquiry},${lead.id},'website','Synthetic message','Fixture'),
  (${'website:'+wrongInquiry},${lead.id},'outlook','Synthetic wrong source','Fixture')`;
 await sql`insert into venue_tours(request_id,lead_id,source,status,starts_at,ends_at) values
  (${active},${lead.id},'direct','scheduled',now()+interval '10 days',now()+interval '10 days 1 hour'),
  (${canceled},${lead.id},'direct','canceled',now()+interval '12 days',now()+interval '12 days 1 hour'),
  (${stale},${lead.id},'direct','scheduled',now()-interval '10 days',now()-interval '9 days'),
  (${agent},${lead.id},'agent','confirmed',now()+interval '14 days',now()+interval '14 days 1 hour')`;
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3220'],{stdio:'inherit',env:process.env});
 let ready=false;
 for(let i=0;i<60;i++){try{if((await request('/')).ok){ready=true;break;}}catch{}if(server.exitCode!==null)break;await pause(500)}
 assert.ok(ready,'Isolated fixture server did not start');
 for(const kind of ['tour','inquiry']){
  const [route,flag] = kind==='tour'?['/tour-booking','scheduled']:['/event-inquiry','sent'];
  for(const suffix of ['', '&receipt=malformed','&receipt='+randomUUID(),'&receipt='+receiptArray(kind==='tour'?active:inquiry)]){
   await verify(route+'?'+flag+'=1'+suffix,kind,false);
  }
  await verify(route+'?'+flag+'=0&receipt='+(kind==='tour'?active:inquiry),kind,false);
  await verify(route+'?'+flag+'=1&receipt='+(kind==='tour'?active:inquiry),kind,true);
 }
 for(const receipt of [canceled,stale,agent])await verify('/tour-booking?scheduled=1&receipt='+receipt,'tour',false);
 await verify('/event-inquiry?sent=1&receipt='+wrongInquiry,'inquiry',false);
 // This fixture-only DDL causes actual database read failures. Never use on a production schema.
 await sql.unsafe('alter table public.venue_messages rename to public_receipt_messages_unavailable').simple();
 try{await verify('/event-inquiry?sent=1&receipt='+inquiry,'inquiry',false);}
 finally{await sql.unsafe('alter table public.public_receipt_messages_unavailable rename to venue_messages').simple();}
 await sql.unsafe('alter table public.venue_tours rename to public_receipt_tours_unavailable').simple();
 try{await verify('/tour-booking?scheduled=1&receipt='+active,'tour',false);}
 finally{await sql.unsafe('alter table public.public_receipt_tours_unavailable rename to venue_tours').simple();}
 const [counts]=await sql`select (select count(*)::int from venue_messages) messages,(select count(*)::int from venue_tours) tours,(select count(*)::int from venue_jobs) jobs`;
 assert.deepEqual({...counts},{messages:2,tours:4,jobs:0});
 console.log('PASS isolated Next.js HTTP: genuine inquiry and future tour verified with analytics off, malformed/missing/wrong-source/canceled/stale receipts and DB errors fail closed, zero automation jobs');
}
function receiptArray(receipt){return receipt+'&receipt='+receipt;}
try{await main();}finally{server?.kill('SIGTERM');await sql.end();}
