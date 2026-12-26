import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeWebhookTarget} from '../src/lib/pms/native-cabin-events.mjs';
import {checkNativeEventSession} from '../src/lib/pms/native-cabin.mjs';
const config={account:'acct_fixture',key:'sk_test_fixture',origin:'https://fixture.vercel.app'};
const requestId='12345678-1234-4234-9234-123456789abc',bookingId='abcdefab-abcd-4bcd-abcd-abcdefabcdef';
const booking={requestId,bookingId,amount:25358,sessionExpires:Math.floor(Date.now()/1000)+1950};
const metadata={horsehead_native_checkout:requestId,horsehead_native_reservation:bookingId};
const session={id:'cs_test_fixture',livemode:false,mode:'payment',client_reference_id:requestId,metadata,currency:'usd',amount_total:booking.amount,expires_at:booking.sessionExpires,status:'complete',payment_status:'paid',payment_intent:'pi_fixture'};
const intent={id:'pi_fixture',livemode:false,metadata},charge={id:'ch_fixture',livemode:false,payment_intent:'pi_fixture'},dispute={id:'dp_fixture',livemode:false,payment_intent:'pi_fixture',charge:'ch_fixture'};
const event=(event_type,entity_id)=>({account_id:config.account,event_type,entity_id});
function fixture(overrides={}){
 const calls=[];const data={'/v1/account':{id:config.account},'/v1/checkout/sessions/cs_test_fixture':session,'/v1/payment_intents/pi_fixture':intent,'/v1/charges/ch_fixture':charge,'/v1/disputes/dp_fixture':dispute,...overrides};
 return {calls,fetcher:async(url,init)=>{calls.push({url,method:init.method});const path=new URL(url).pathname;assert.ok(Object.hasOwn(data,path),path);return Response.json(data[path]);}};
}
test('only exact sandbox canonical metadata resolves checkout / intent / refund / dispute events',async()=>{
 for(const e of [event('checkout.session.completed',session.id),event('checkout.session.expired',session.id),event('checkout.session.async_payment_succeeded',session.id),event('payment_intent.succeeded',intent.id),event('charge.refunded',charge.id),event('charge.dispute.created',dispute.id)]){
  const f=fixture();const result=await nativeWebhookTarget(config,e,f.fetcher);assert.equal(result.outcome,'target');assert.equal(result.bookingId,bookingId);assert.equal(result.requestId,requestId);assert.ok(f.calls.every(c=>c.method==='GET'));
  assert.equal(await checkNativeEventSession(config,booking,session.id,result.paymentIntent,f.fetcher),true);
 }
});
test('cross-account, live/wrong ID, missing tags, and inconsistent dispute or payment references cannot confirm',async()=>{
 const f=fixture();assert.equal((await nativeWebhookTarget(config,{...event('checkout.session.completed',session.id),account_id:'acct_wrong'},f.fetcher)).outcome,'review');assert.equal(f.calls.length,0);
 for(const override of [{...session,livemode:true},{...session,id:'cs_test_other'},{...session,metadata:{horsehead_native_checkout:requestId}}]){
  assert.equal((await nativeWebhookTarget(config,event('checkout.session.completed',session.id),fixture({'/v1/checkout/sessions/cs_test_fixture':override}).fetcher)).outcome,'review');
 }
 assert.equal((await nativeWebhookTarget(config,event('checkout.session.completed',session.id),fixture({'/v1/checkout/sessions/cs_test_fixture':{...session,metadata:{}}}).fetcher)).outcome,'not_native');
 assert.equal((await nativeWebhookTarget(config,event('charge.dispute.created',dispute.id),fixture({'/v1/charges/ch_fixture':{...charge,payment_intent:'pi_other'}}).fetcher)).outcome,'review');
 assert.equal(await checkNativeEventSession(config,booking,session.id,'pi_other',fixture().fetcher),false);
 assert.equal(await checkNativeEventSession(config,{...booking,amount:1},session.id,intent.id,fixture().fetcher),false);
 await assert.rejects(()=>nativeWebhookTarget(config,event('checkout.session.completed',session.id),fixture({'/v1/account':{id:'acct_wrong'}}).fetcher));
});
