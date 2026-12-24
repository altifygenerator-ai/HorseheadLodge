import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {scryptSync,createHmac} from 'node:crypto';
import postgres from 'postgres';
const db=new URL(process.env.DATABASE_URL||'http://invalid');
assert.equal(db.hostname,'127.0.0.1');
assert.equal(db.pathname,'/horsehead_http_fixture');
assert.equal(process.env.HORSEHEAD_DISPOSABLE_TEST,'true');
assert.equal(process.env.VERCEL_ENV,'production');
assert.equal(process.env.HHL_PUBLIC_SHADOW_COEXISTENCE,'true');
assert.equal(process.env.NEXT_PUBLIC_SITE_LIVE,'true');
assert.equal(process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE,'true');
assert.equal(process.env.HORSEHEAD_SEND_MODE,'shadow');
assert.equal(process.env.HORSEHEAD_SMS_MODE,'shadow');
const origin='http://127.0.0.1:3221',sql=postgres(process.env.DATABASE_URL,{max:1,prepare:false});
let server;
const req=(path,opts={})=>fetch(origin+path,{redirect:'manual',signal:AbortSignal.timeout(10000),...opts});
const pass='Fixture-shadow-password-123';
const salt=Buffer.alloc(16,8);
const hash='scrypt:'+salt.toString('hex')+':'+scryptSync(pass,salt,64).toString('hex');
const session=(email,version=1)=>{const data=Buffer.from(JSON.stringify({email,version,until:Date.now()+600000})).toString('base64url');return 'horsehead-operations='+data+'.'+createHmac('sha256',process.env.HORSEHEAD_STAFF_SECRET).update('production:'+data).digest('base64url')};
async function login(email){
 return req('/operations/login',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded','origin':origin,'sec-fetch-site':'same-origin'},body:new URLSearchParams({email,secret:pass})});
}
async function denied(path,cookie){
 const res=await req(path,{headers:cookie?{cookie}:{}}),html=await res.text();
 assert.ok(res.status===307&&new URL(res.headers.get('location'),origin).pathname==='/operations'||res.status===200&&html.includes('NEXT_REDIRECT;replace;/operations;307;'),path);
}
try{
 for(const [email,role,active] of [['shadow-owner@example.test','owner',true],['shadow-manager@example.test','manager',true],['shadow-staff@example.test','staff',true],['shadow-pending@example.test','staff',false]]){
  await sql`insert into venue_staff_users(email,name,role,password_hash,enabled) values(${email},${'Shadow '+role},${role},${hash},true)`;
  await sql`insert into pms_private.preview_invite(email,activated_at) values(${email},case when ${active} then now() else null end)`;
 }
 // The previous preview HTTP fixture did not include the production-only
 // channel feed view. Create its interface and realistic synthetic rows locally.
 await sql.unsafe("create table pms_private.lodge_feeds(resource_id text not null,provider text not null,token text not null,url text,problem boolean not null default false,checked_at timestamptz,attempted_at timestamptz,primary key(resource_id,provider))").simple();
 await sql`insert into pms_private.lodge_feeds(resource_id,provider,token,url,checked_at)
   select units.resource_id,provider, 'fixture-token', null, null from
   (select resource_id from pms_private.desk_units order by resource_id limit 1) units
   cross join (values('Airbnb'),('Vrbo')) p(provider)`;
 const [before]=await sql`select count(*)::int n from venue_jobs`;
 // A production-shaped configuration with invented keys, no external access.
 // Parent is explicitly disposable, child disables the test flag ONLY so the
 // local page can render the live-shaped widget. Outbound fetch is intercepted.
 server=spawn(process.execPath,['--require','./tests/public-shadow-network-fence.cjs','node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3221'],{stdio:'inherit',env:{...process.env,HORSEHEAD_DISPOSABLE_TEST:'false',HORSEHEAD_TURNSTILE_MODE:'live',HORSEHEAD_TURNSTILE_SITE_KEY:'fixture_site_key_not_a_real_key',HORSEHEAD_TURNSTILE_SECRET_KEY:'fixture_secret_not_a_real_key',HORSEHEAD_TURNSTILE_HOSTNAME:'example.test',HORSEHEAD_SMS_CONSENT_FORM_ENABLED:'true',HHL_ENABLE_INVOICE_POSTING:'true'}});
 let ready=false;
 for(let i=0;i<60;i++){try{if((await req('/')).ok){ready=true;break}}catch{} if(server.exitCode!==null)break;await new Promise(r=>setTimeout(r,500));}
 assert.ok(ready);
 for(const role of ['owner','manager','staff']){
  const email='shadow-'+role+'@example.test',r=await login(email);
  assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/operations');
  const cookie=r.headers.get('set-cookie')?.match(/horsehead-operations=[^;]+/)?.[0];assert.ok(cookie);
  const desk=await req('/operations?tab=invoices',{headers:{cookie}});assert.equal(desk.status,200);
  const html=await desk.text();assert.ok(html.includes('Shadow '+role));assert.ok(html.includes('Save draft'));assert.ok(!html.includes('Create in QuickBooks without emailing'));assert.ok(!html.includes('Check QuickBooks'));
  const cal=await req('/operations/calendar',{headers:{cookie}});assert.equal(cal.status,200);assert.ok((await cal.text()).includes('Staff calendar · current PMS records'));
  if(role!=='owner')await denied('/operations/channels',cookie);
  else {const channels=await req('/operations/channels',{headers:{cookie}});assert.equal(channels.status,200);const body=await channels.text();assert.ok(body.includes('Existing source feeds remain read-only'));assert.ok(body.includes('Airbnb')&&body.includes('Vrbo'));assert.ok(!body.includes('Check and import')&&!body.includes('Private PMS export link'));}
  if(role==='staff')await denied('/operations/availability',cookie);
 }
 const pending=await login('shadow-pending@example.test');assert.ok(pending.headers.get('location').includes('error=login'));
 await denied('/operations/calendar',session('shadow-pending@example.test'));
 await denied('/operations/calendar',session('shadow-manager@example.test',999));
 await denied('/operations/calendar');
 const form=await req('/event-inquiry');assert.equal(form.status,200);
 const body=await form.text();assert.ok(body.includes('Tell us about your plans'));assert.ok(!body.includes('Optional text updates'));
 assert.equal((await req('/api/venue/run',{headers:{authorization:'Bearer '+process.env.CRON_SECRET}})).status,404);
 assert.equal((await req('/api/venue/sms',{method:'POST'})).status,404);
 assert.equal((await req('/book-cabin')).status,404);
 assert.equal((await sql`select count(*)::int n from venue_jobs`)[0].n,before.n);
 console.log('PASS public-shadow HTTP: public inquiry and activated owner/manager/staff sessions coexist, stale and pending sessions denied, role restrictions, no source editing, no provider posting or outbound endpoints, zero new jobs');
}finally{server?.kill('SIGTERM');await sql.end();}
