import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeCabinConfig,nativeDates,guestInput,mintQuote,readQuote,guestToken,readGuestToken,createNativeCheckout,readNativeCheckout,findNativeCheckout} from '../src/lib/pms/native-cabin.mjs';
const env={HORSEHEAD_NATIVE_CABIN_CHECKOUT:'sandbox',HORSEHEAD_NATIVE_CHECKOUT_ISOLATED:'true',VERCEL_ENV:'preview',HORSEHEAD_DISPOSABLE_TEST:'true',HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS:'false',
 HORSEHEAD_SANDBOX_CHECKOUT:'true',HORSEHEAD_STRIPE_PROBE_MODE:'sandbox',HORSEHEAD_WEBHOOK_INGEST_MODE:'sandbox',HORSEHEAD_SEND_MODE:'shadow',
 HORSEHEAD_SMS_MODE:'shadow',NEXT_PUBLIC_SITE_LIVE:'false',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false',STRIPE_SECRET_KEY:'sk_test_fixture',
 STRIPE_SANDBOX_ACCOUNT_ID:'acct_fixture',HORSEHEAD_PUBLIC_URL:'https://fixture.vercel.app',HORSEHEAD_NATIVE_BOOKING_SIGNING_KEY:'ab'.repeat(32)};
const config=nativeCabinConfig(env);
const booking={requestId:'12345678-1234-4234-9234-123456789abc',bookingId:'abcdefab-abcd-4bcd-abcd-abcdefabcdef',amount:25358,sessionExpires:Math.floor(Date.now()/1000)+1950};
const session={id:'cs_test_fixture',livemode:false,mode:'payment',client_reference_id:booking.requestId,metadata:{horsehead_native_checkout:booking.requestId,horsehead_native_reservation:booking.bookingId},currency:'usd',amount_total:booking.amount,expires_at:booking.sessionExpires,status:'open',payment_status:'unpaid',url:'https://checkout.stripe.com/g/pay/cs_test_fixture'};
const pi={id:'pi_fixture',livemode:false,amount_received:booking.amount,amount:booking.amount,currency:'usd',status:'succeeded',metadata:session.metadata,latest_charge:{
id:'ch_fixture',livemode:false,payment_intent:'pi_fixture',currency:'usd',paid:true,captured:true,status:'succeeded',amount_captured:booking.amount,amount_refunded:0,disputed:false}};
const paid={...session,status:'complete',payment_status:'paid',payment_intent:'pi_fixture'};
function fixture(s=session,intent=pi,account='acct_fixture'){
 const calls=[];return {calls,fetcher:async(url,init)=>{calls.push({url,init});return Response.json(url.endsWith('/account')?{id:account}:url.includes('/payment_intents/')?intent:s);}};
}
test('native mode is absent by default and refuses live, production and ambiguous config',()=>{
 assert.ok(config);assert.equal(nativeCabinConfig({}),null);
 for(const override of [{VERCEL_ENV:'production'},{HORSEHEAD_DISPOSABLE_TEST:'false'},{STRIPE_SECRET_KEY:'sk_live_bad'},{HORSEHEAD_NATIVE_CHECKOUT_ISOLATED:'false'},{NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'true'},{HORSEHEAD_NATIVE_BOOKING_SIGNING_KEY:'short'}])assert.equal(nativeCabinConfig({...env,...override}),null);
});
test('valid dates and contact require policy acceptance; quote and guest access tokens cannot be interchanged, edited or expired',()=>{
 const dates=nativeDates({unit:'foo',arrival:'2030-01-01',departure:'2030-01-03',guests:2});assert.ok(dates);
 assert.equal(nativeDates({...dates,arrival:'2030-02-30'}),null);assert.equal(nativeDates({...dates,guests:1.2}),null);
 assert.equal(guestInput({name:'Test',email:'TEST@example.invalid',phone:'5551234567',accept:false}),null);
 assert.equal(guestInput({name:'Test',email:'TEST@example.invalid',phone:'5551234567',accept:true}).email,'test@example.invalid');
 const q=mintQuote(config,dates,{rate_id:'fafafafa-fafa-4afa-bafa-fafafafafafa',approved_at:new Date(),policy:'Synthetic approved policy',total:25358},1000);
 assert.equal(readQuote(config,q,1001).total,25358);assert.equal(readQuote(config,q+'0',1001),null);assert.equal(readQuote(config,q,301001),null);
 assert.equal(readGuestToken(config,q,1001),null);
 const t=guestToken(config,booking.requestId,1000);assert.equal(readGuestToken(config,t,1001),booking.requestId);assert.equal(readQuote(config,t,1001),null);
});
test('native Stripe test session is exact account, amount, metadata, expiry and stable idempotency',async()=>{
 const f=fixture();assert.deepEqual(await createNativeCheckout(config,booking,f.fetcher),{sessionId:session.id,url:session.url});
 const post=f.calls.at(-1);assert.equal(post.init.headers['Idempotency-Key'],'horsehead-native-'+booking.requestId);
 assert.equal(post.init.body.get('line_items[0][price_data][unit_amount]'),String(booking.amount));
 assert.equal(post.init.body.get('expires_at'),String(booking.sessionExpires));
 assert.equal(post.init.body.get('customer_email'),null);
 for(const s of [{...session,amount_total:1},{...session,livemode:true},{...session,metadata:{}},{...session,url:'https://not-stripe.invalid/foo'}])await assert.rejects(createNativeCheckout(config,booking,fixture(s).fetcher));
 await assert.rejects(createNativeCheckout(config,booking,fixture(session,pi,'acct_wrong').fetcher));
});
test('receipt ignores browser claims and verifies session, exact intent, charge, amount and refund/dispute status',async()=>{
 assert.equal((await readNativeCheckout(config,booking,session.id,fixture().fetcher)).state,'open');
 assert.equal((await readNativeCheckout(config,booking,session.id,fixture(paid).fetcher)).state,'verified');
 for(const intent of [{...pi,metadata:{}},{...pi,amount_received:100},{...pi,latest_charge:{...pi.latest_charge,amount_refunded:10}},{...pi,latest_charge:{...pi.latest_charge,disputed:true}}])
  assert.equal((await readNativeCheckout(config,booking,session.id,fixture(paid,intent).fetcher)).state,'review');
 assert.equal((await readNativeCheckout(config,booking,session.id,fixture({...paid,client_reference_id:'other'}).fetcher)).state,'review');
});

test('uncertain checkout recovery uses only a bounded read and exact session identity',async()=>{
 const f=fixture({data:[{...session,client_reference_id:'unrelated',metadata:{}},session],has_more:false});
 assert.equal(await findNativeCheckout(config,booking,f.fetcher),session.id);
 assert.ok(f.calls.every(c=>c.init.method==='GET'));
 const url=new URL(f.calls.at(-1).url);assert.equal(url.pathname,'/v1/checkout/sessions');
 assert.equal(url.searchParams.get('limit'),'100');
 assert.equal(url.searchParams.get('created[lte]'),String(booking.sessionExpires));
 for(const page of [{data:[session],has_more:true},{data:[session,{...session,id:'cs_test_other'}],has_more:false},{data:[{...session,livemode:true}],has_more:false},{data:[],has_more:false},{data:[{...session,amount_total:1}],has_more:false}]){
  assert.equal(await findNativeCheckout(config,booking,fixture(page).fetcher),null);
 }
 await assert.rejects(()=>findNativeCheckout(config,booking,fixture({data:[session],has_more:false},pi,'acct_wrong').fetcher));
});
test('expired checkout releases only for terminal verified unpaid evidence',async()=>{
 const past={...booking,sessionExpires:Math.floor(Date.now()/1000)-60};
 const expired={...session,expires_at:past.sessionExpires,status:'expired',payment_status:'unpaid'};
 assert.equal((await readNativeCheckout(config,past,session.id,fixture(expired).fetcher)).state,'expired');
 const cancelled={...pi,status:'canceled',amount_received:0,latest_charge:null};
 const attached={...expired,payment_intent:pi.id};
 assert.equal((await readNativeCheckout(config,past,session.id,fixture(attached,cancelled).fetcher)).state,'expired');
 for(const [s,intent] of [[{...expired,payment_status:'paid'},pi],[{...expired,payment_intent:pi.id},pi],[attached,{...cancelled,status:'processing'}],[attached,{...cancelled,metadata:{}}],[attached,{...cancelled,livemode:true}]]){
  assert.equal((await readNativeCheckout(config,past,session.id,fixture(s,intent).fetcher)).state,'review');
 }
 assert.equal((await readNativeCheckout(config,booking,session.id,fixture({...session,status:'expired'}).fetcher)).state,'review');
});
test('verified refund and dispute observations retain canonical evidence for review',async()=>{
 const refund=await readNativeCheckout(config,booking,session.id,fixture(paid,{...pi,latest_charge:{...pi.latest_charge,amount_refunded:500}}).fetcher);
 assert.equal(refund.state,'review');assert.equal(refund.reference,pi.id);assert.equal(refund.net,booking.amount-500);assert.equal(refund.reversed,true);
 const dispute=await readNativeCheckout(config,booking,session.id,fixture(paid,{...pi,latest_charge:{...pi.latest_charge,disputed:true}}).fetcher);
 assert.equal(dispute.state,'review');assert.equal(dispute.disputed,true);assert.equal(dispute.net,booking.amount);
});
