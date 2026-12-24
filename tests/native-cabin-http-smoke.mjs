import assert from 'node:assert/strict';
import postgres from 'postgres';
import {spawn} from 'node:child_process';
import {createHmac} from 'node:crypto';
const db=new URL(process.env.DATABASE_URL??'http://invalid');
assert.equal(db.hostname,'127.0.0.1');assert.equal(db.pathname,'/native_cabin_http_fixture');
assert.equal(process.env.HORSEHEAD_DISPOSABLE_TEST,'true');
const sql=postgres(process.env.DATABASE_URL,{max:1,prepare:false});
const origin='http://127.0.0.1:3219',approvedOrigin='https://native-fixture.vercel.app';
const env={...process.env,VERCEL_ENV:'preview',HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS:'false',HORSEHEAD_NATIVE_CABIN_CHECKOUT:'sandbox',HORSEHEAD_TURNSTILE_MODE:'test',HORSEHEAD_TURNSTILE_ISOLATED:'true',HORSEHEAD_TURNSTILE_SITE_KEY:'1x00000000000000000000AA',HORSEHEAD_TURNSTILE_SECRET_KEY:'1x0000000000000000000000000000000AA',HORSEHEAD_NATIVE_CHECKOUT_ISOLATED:'true',HORSEHEAD_SANDBOX_CHECKOUT:'true',HORSEHEAD_STRIPE_PROBE_MODE:'sandbox',HORSEHEAD_WEBHOOK_INGEST_MODE:'sandbox',HORSEHEAD_SEND_MODE:'shadow',HORSEHEAD_SMS_MODE:'shadow',NEXT_PUBLIC_SITE_LIVE:'false',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false',STRIPE_SECRET_KEY:'sk_test_native_fixture',STRIPE_SANDBOX_ACCOUNT_ID:'acct_nativefixture',STRIPE_WEBHOOK_SECRET:'whsec_native_fixture_only',HORSEHEAD_STAFF_SECRET:'native_fixture_session_signing_secret_only',HORSEHEAD_PUBLIC_URL:approvedOrigin,HORSEHEAD_NATIVE_BOOKING_SIGNING_KEY:'ba'.repeat(32),CRON_SECRET:'fixture-only-cron-secret-native',NODE_OPTIONS:'--import=./tests/native-cabin-http-mock.mjs'};
const request=(path,opts={})=>fetch(origin+path,{redirect:'manual',signal:AbortSignal.timeout(10000),...opts});
const post=(path,body,extras={})=>request('/api/native-cabin/'+path,{method:'POST',headers:{origin:approvedOrigin,'content-type':'application/json','x-vercel-forwarded-for':'127.0.0.1',...extras},...(body===undefined?{}:{body:JSON.stringify(body)})});
const signedEvent=(event,valid=true)=>{
 const raw=JSON.stringify(event),t=Math.floor(Date.now()/1000),sig=createHmac('sha256',env.STRIPE_WEBHOOK_SECRET).update(t+'.'+raw).digest('hex');
 return request('/api/webhooks/stripe',{method:'POST',headers:{'content-type':'application/json','stripe-signature':valid?'t='+t+',v1='+sig:'invalid'},body:raw});
};
const event=(id,type,entity,overrides={})=>({object:'event',id:'evt_'+id,type,livemode:false,account:env.STRIPE_SANDBOX_ACCOUNT_ID,data:{object:{id:entity}},...overrides});
const staffSession=(email,version=1,until=Date.now()+600000)=>{const body=Buffer.from(JSON.stringify({email,version,until})).toString('base64url');return 'horsehead-operations='+body+'.'+createHmac('sha256',env.HORSEHEAD_STAFF_SECRET).update(body).digest('base64url')};
const pause=ms=>new Promise(r=>setTimeout(r,ms));let server;
async function main(){
 await sql`insert into pms_private.resource(id,name,kind,active) values('main-lodge','Fixture Main Lodge','lodging',true)`;
 await sql`insert into pms_private.lodge_feeds values('main-lodge','Airbnb','https://example.invalid/airbnb',now(),false),('main-lodge','Find A Place','https://example.invalid/fap',now(),false)`;
 const [d]=await sql`select ((now() at time zone 'America/Chicago')::date+10)::text a,((now() at time zone 'America/Chicago')::date+12)::text b`;
 await sql`insert into pms_private.native_cabin_rate_plan(resource_id,start_date,end_date,nightly_cents,cleaning_cents,tax_bps,tax_cleaning,min_nights,max_nights,max_guests,policy,owner_reference,approved_at,required_providers,enabled)
 values('main-lodge',${d.a}::date,${d.b}::date+10,10000,3000,1025,true,2,7,4,'Synthetic approved policy only','fixture',now(),array['Airbnb','Find A Place'],true)`;
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3219'],{stdio:'inherit',env});
 let ready=false;for(let i=0;i<80;i++){try{const r=await request('/book-cabin');if(r.ok){const html=await r.text();assert.match(html,/Horsehead cabin checkout test/);assert.match(html,/cf-turnstile-response/);ready=true;break;}}catch{}if(server.exitCode!==null)break;await pause(500);}
 assert.ok(ready,'Sandbox guest page failed startup');
 assert.equal((await post('quote',{unit:'main-lodge',arrival:d.a,departure:d.b,guests:2},{origin:'https://different.invalid'})).status,403);
 assert.equal((await post('receipt',undefined)).status,404);
 assert.equal((await post('run',undefined)).status,401);
 const quoteInput={unit:'main-lodge',arrival:d.a,departure:d.b,guests:2};
 assert.equal((await post('quote',quoteInput)).status,403);
 assert.equal((await post('quote',{...quoteInput,turnstileToken:'fake-token'})).status,403);
 const r=await post('quote',{...quoteInput,turnstileToken:'XXXX.DUMMY.TOKEN.XXXX'});assert.equal(r.status,200);const quote=await r.json();assert.equal(quote.total,25358);
 const checkoutInput={quote:quote.quote,name:'Synthetic Guest',email:'test@example.invalid',phone:'5551234567',accept:true};
 assert.equal((await post('checkout',checkoutInput)).status,403);
 assert.equal((await sql`select count(*)::int n from pms_private.reservation`)[0].n,0);
 const check=await post('checkout',{...checkoutInput,turnstileToken:'XXXX.DUMMY.TOKEN.XXXX'});
 assert.equal(check.status,200);const checkout=await check.json();assert.match(checkout.url,/^https:\/\/checkout\.stripe\.com\/g\/pay\/cs_test_/);
 const cookie=check.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Lax/);
 const access=cookie.split(';')[0];assert.ok(access.startsWith('hhl_native_guest='));
 const [held]=await sql`select r.state,a.state as allocation from pms_private.reservation r join pms_private.allocation a on a.reservation_id=r.id`;assert.equal(held.state,'held');assert.equal(held.allocation,'held');
 const invalid=await post('receipt',undefined,{cookie:access+'0'});assert.equal(invalid.status,404);
 const receipt=await post('receipt',undefined,{cookie:access});assert.equal(receipt.status,200);const result=await receipt.json();assert.equal(result.state,'confirmed');assert.equal(result.total,25358);assert.ok(!JSON.stringify(result).includes('test@example.invalid'));assert.ok(!JSON.stringify(result).includes('pi_native'));
 const repeat=await post('receipt',undefined,{cookie:access});assert.equal((await repeat.json()).state,'confirmed');
 const [count]=await sql`select (select count(*)::int from pms_private.payment_reference) as refs,(select count(*)::int from pms_private.payment_snapshot) as snapshots,(select count(*)::int from pms_private.reservation where state='confirmed') as confirmed`;
 assert.deepEqual(count,{refs:1,snapshots:1,confirmed:1});
 assert.equal((await post('quote',{...quoteInput,turnstileToken:'XXXX.DUMMY.TOKEN.XXXX'})).status,409);
 // A canonical refund observation cannot erase or reopen confirmed nights.
 const adverse=await post('receipt',undefined,{cookie:access});assert.equal((await adverse.json()).state,'review');
 const [risk]=await sql`select r.state,a.state as allocation,c.state checkout from pms_private.reservation r join pms_private.allocation a on a.reservation_id=r.id join pms_private.native_cabin_checkout c on c.reservation_id=r.id`;
 assert.deepEqual(risk,{state:'confirmed',allocation:'confirmed',checkout:'review'});
 assert.equal((await sql`select count(*)::int n from pms_private.payment_snapshot where reversed and net_paid_cents=24858`)[0].n,1);
 // A second checkout is accepted by the mocked provider but the response
 // returns HTTP 503. Receipt cookie survives, inventory remains blocked; worker
 // recovers by GET, no second create and no real provider access.
 const [nextDates]=await sql`select ${d.b}::date::text a,(${d.b}::date+2)::text b`;
 const nextQuote=await post('quote',{unit:'main-lodge',arrival:nextDates.a,departure:nextDates.b,guests:2,turnstileToken:'XXXX.DUMMY.TOKEN.XXXX'});
 assert.equal(nextQuote.status,200);const next=await nextQuote.json();
 const uncertain=await post('checkout',{...checkoutInput,quote:next.quote,email:'second@example.invalid',turnstileToken:'XXXX.DUMMY.TOKEN.XXXX'});
 assert.equal(uncertain.status,503);const recoveryCookie=uncertain.headers.get('set-cookie')?.split(';')[0];assert.ok(recoveryCookie);
 const [unbound]=await sql`select c.id,c.session_id,r.hold_expires_at,c.expires_at from pms_private.native_cabin_checkout c join pms_private.reservation r on r.id=c.reservation_id where c.state='created'`;
 assert.equal(unbound.session_id,null);assert.ok(+unbound.hold_expires_at>+unbound.expires_at);
 // The signed event is stored before the guest returns, when the ordinary
 // one-minute unbound polling delay has not elapsed. Stale event types must
 // refetch canonical state rather than treat the historical payload as truth.
 const nativeEvent=event('native_recovered','checkout.session.completed','cs_test_native_fixture_2');
 assert.equal((await signedEvent(nativeEvent,false)).status,401);
 assert.equal((await signedEvent({...nativeEvent,account:'acct_wrong'})).status,403);
 assert.equal((await signedEvent({...nativeEvent,livemode:true})).status,403);
 assert.equal((await signedEvent(nativeEvent)).status,200);
 assert.equal((await signedEvent(nativeEvent)).status,200);
 assert.equal((await signedEvent(event('native_old','checkout.session.expired','cs_test_native_fixture_1'))).status,200);
 assert.equal((await signedEvent(event('unrelated','checkout.session.completed','cs_test_unrelated'))).status,200);
 // A generic shadow reviewer may have already consumed an event. Native inbox
 // has an independent cursor and must still recover it.
 await sql`update pms_private.webhook_inbox set state='processed' where event_id='evt_native_recovered'`;
 const worker=await post('run',undefined,{authorization:'Bearer '+env.CRON_SECRET});assert.equal(worker.status,200);
 assert.equal((await sql`select state from pms_private.native_cabin_checkout where id=${unbound.id}`)[0].state,'confirmed','Signed inbox must confirm before the browser receipt');
 const outcomes=await sql`select event_id,outcome from pms_private.native_cabin_webhook_review order by event_id`;
 assert.deepEqual(Array.from(outcomes,x=>({...x})),[{event_id:'evt_native_old',outcome:'review'},{event_id:'evt_native_recovered',outcome:'checked'},{event_id:'evt_unrelated',outcome:'not_native'}]);
 const recovered=await post('receipt',undefined,{cookie:recoveryCookie});assert.equal((await recovered.json()).state,'confirmed');
 // PI event resolves only through the exact canonical session; dispute/refund
 // event replays and delayed provider event order cannot create a second charge.
 assert.equal((await signedEvent(event('native_pi','payment_intent.succeeded','pi_native_fixture_2'))).status,200);
 assert.equal((await signedEvent(event('native_refund','charge.refunded','ch_native_fixture_1'))).status,200);
 assert.equal((await signedEvent(event('native_dispute','charge.dispute.created','dp_native_fixture_1'))).status,200);
 assert.equal((await post('run',undefined,{authorization:'Bearer '+env.CRON_SECRET})).status,200);
 assert.equal((await post('run',undefined,{authorization:'Bearer '+env.CRON_SECRET})).status,200);
 assert.equal((await sql`select count(*)::int n from pms_private.native_cabin_webhook_review`)[0].n,6);
 assert.equal((await sql`select count(*)::int n from pms_private.native_cabin_webhook_review where outcome='review'`)[0].n,3);
 assert.equal((await sql`select count(*)::int n from pms_private.webhook_inbox where state='pending'`)[0].n,5);
 assert.equal((await signedEvent(event('native_transient','checkout.session.completed','cs_test_transient'))).status,200);
 assert.equal((await post('run',undefined,{authorization:'Bearer '+env.CRON_SECRET})).status,503);
 assert.equal((await sql`select outcome from pms_private.native_cabin_webhook_review where event_id='evt_native_transient'`)[0].outcome,'retry');
 assert.equal((await post('run',undefined,{authorization:'Bearer '+env.CRON_SECRET})).status,200);

 // Actual Next server session and role guards, not browser-side visibility.
 for(const [email,version,until] of [['staff@fixture.invalid',1,Date.now()+600000],['disabled@fixture.invalid',1,Date.now()+600000],['owner@fixture.invalid',99,Date.now()+600000],['owner@fixture.invalid',1,Date.now()-1000],[null,1,Date.now()+600000]]){
  const res=await request('/operations/cabin-payments',{headers:email?{cookie:staffSession(email,version,until)}:{}});
  const html=await res.text();assert.ok(res.status===404||res.status===200&&html.includes('NEXT_HTTP_ERROR_FALLBACK;404'));assert.ok(!html.includes('Refund / reversal evidence')&&!html.includes('Fixture Main Lodge'));
 }
 for(const email of ['owner@fixture.invalid','manager@fixture.invalid']){
  const res=await request('/operations/cabin-payments',{headers:{cookie:staffSession(email)}});assert.equal(res.status,200);
  const html=await res.text();assert.ok(html.includes('Cabin payment review')&&html.includes('Fixture Main Lodge')&&html.includes('Refund / reversal evidence')&&html.includes('Needs review')&&html.includes('Confirmed')&&html.includes('deliveries awaiting retry'));
  for(const secret of ['test@example.invalid','second@example.invalid','5551234567','pi_native_fixture','cs_test_native_fixture','fixture-only-cron-secret-native'])assert.ok(!html.includes(secret));
 }

 const [newCounts]=await sql`select (select count(*)::int from pms_private.native_cabin_checkout) checkouts,(select count(*)::int from pms_private.payment_reference) refs,(select count(*)::int from pms_private.payment_snapshot) snapshots,(select count(*)::int from pms_private.reservation where state='confirmed') confirmed`;
 assert.deepEqual(newCounts,{checkouts:2,refs:2,snapshots:3,confirmed:2});
 console.log('PASS actual Next.js guest routes: quote, atomic hold, Stripe sandbox mock, receipt auth, canonical payment, replay, overlap, refund review preserves inventory, lost-create response recovered by signed inbox worker GET; role-gated read-only checkout review');
}
try{await main()}finally{server?.kill('SIGTERM');await sql.end();}
