import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkoutConfig,createTestCheckout,readTestCheckout,reconcileTestDelivery,validCheckoutUrl} from '../src/lib/pms/sandbox-checkout.mjs';
const run='11111111-1111-4111-8111-111111111111',account='acct_fixture',origin='https://fixture.vercel.app';
const env={HORSEHEAD_SANDBOX_CHECKOUT:'true',HORSEHEAD_STRIPE_PROBE_MODE:'sandbox',HORSEHEAD_WEBHOOK_INGEST_MODE:'sandbox',HORSEHEAD_SEND_MODE:'shadow',HORSEHEAD_SMS_MODE:'shadow',NEXT_PUBLIC_SITE_LIVE:'false',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false',STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_SANDBOX_ACCOUNT_ID:account,HORSEHEAD_PUBLIC_URL:origin};
const cfg=checkoutConfig(env);
const session={id:'cs_test_fixture',livemode:false,mode:'payment',client_reference_id:run,metadata:{horsehead_test_run:run},currency:'usd',amount_total:100,status:'open',url:'https://checkout.stripe.com/c/pay/cs_test_fixture'};
const paid={...session,status:'complete',payment_status:'paid',payment_intent:'pi_fixture'};
const pi={id:'pi_fixture',livemode:false,metadata:{horsehead_test_run:run},amount_received:100,amount:100,currency:'usd',status:'succeeded',latest_charge:{id:'ch_fixture',livemode:false,payment_intent:'pi_fixture',currency:'usd',paid:true,captured:true,status:'succeeded',amount_captured:100,amount_refunded:0,disputed:false}};
test('sandbox checkout fails closed unless all safety flags and test credentials match',()=>{
 assert.ok(cfg);
 for(const [key,value] of Object.entries({STRIPE_SECRET_KEY:'sk_live_fixture',HORSEHEAD_SEND_MODE:'live',HORSEHEAD_SMS_MODE:'live',NEXT_PUBLIC_SITE_LIVE:'true',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'true',HORSEHEAD_SANDBOX_CHECKOUT:'false',HORSEHEAD_PUBLIC_URL:'https://horseheadlakelodge.com'}))assert.equal(checkoutConfig({...env,[key]:value}),null);
 assert.equal(checkoutConfig({...env,NEXT_PUBLIC_SITE_LIVE:undefined}),null);
 assert.equal(validCheckoutUrl('https://checkout.stripe.com.evil.test/c/pay/x'),false);
});
test('checkout creation uses account verification, test-only fixed amount, no guest data, stable idempotency key',async()=>{
 let calls=0;
 const fake=async(url,opts)=>{
  calls++;if(url.endsWith('/account')){assert.equal(opts.method,'GET');return Response.json({id:account});}
  assert.equal(opts.method,'POST');assert.equal(opts.headers['Idempotency-Key'],'horsehead-sandbox-'+run);
  assert.equal(opts.body.get('line_items[0][price_data][unit_amount]'),'100');
  assert.equal(opts.body.get('payment_intent_data[metadata][horsehead_test_run]'),run);
  assert.equal(opts.body.has('customer_email'),false);return Response.json(session);
 };
 assert.equal((await createTestCheckout(cfg,run,fake)).sessionId,session.id);assert.equal(calls,2);
 await assert.rejects(()=>createTestCheckout({...cfg,key:'sk_live_fixture'},run,fake));assert.equal(calls,2);
 await assert.rejects(()=>createTestCheckout(cfg,run,async()=>Response.json({id:'acct_other'})));
});
test('canonical payment plus independent signed webhook receipt required',async()=>{
 const fake=async(url,opts)=>{assert.equal(opts.method,'GET');return Response.json(url.endsWith('/account')?{id:account}:url.includes('payment_intents/')?pi:paid);};
 const result=await readTestCheckout(cfg,run,session.id,fake);
 assert.equal(result.outcome,'paid_waiting_webhook');
 assert.equal(reconcileTestDelivery(result,false).outcome,'paid_waiting_webhook');
 assert.equal(reconcileTestDelivery(result,true).outcome,'verified');
});
test('unpaid, expired, mismatched, refunded, wrong-run events never verify',async()=>{
 const read=(s,p=pi)=>readTestCheckout(cfg,run,session.id,async(url)=>Response.json(url.endsWith('/account')?{id:account}:url.includes('payment_intents/')?p:s));
 for(const [s,p,expected] of [[session,pi,'not_paid'],[{...session,status:'expired'},pi,'expired'],[{...paid,livemode:true},pi,'review'],[paid,{...pi,metadata:{}},'review'],[paid,{...pi,latest_charge:{...pi.latest_charge,amount_refunded:100}},'review']]){
 const result=await read(s,p);assert.equal(reconcileTestDelivery(result,true).outcome,expected);
 }
});
test('checkout error isolates stage without returning raw provider details',async()=>{
 const fake=async url=>url.endsWith('/account')?Response.json({id:account}):Response.json({error:{message:'private',code:'parameter_missing',param:'line_items[0]'}},{status:400});
 await assert.rejects(()=>createTestCheckout(cfg,run,fake),{message:'stripe_session_400_parameter_missing_line_items'});
});
test('Stripe hosted sandbox links must match the authenticated checkout ID',async()=>{
 const url=session.url.replace('/c/pay/','/g/pay/')+'#fixture';
 for(const link of [session.url,url])assert.equal(validCheckoutUrl(link,session.id),true);
 for(const link of [url.replace('cs_test','cs_live'),url.replace('fixture','other'),url.replace('/g/','/z/'),url.replace('stripe.com','stripe.com.example'),url.replace('https:','http:'),url.replace('#','/more#')])
  assert.equal(validCheckoutUrl(link,session.id),false);
 const fake=async path=>Response.json(path.endsWith('/account')?{id:account}:{...session,url});
 assert.equal((await createTestCheckout(cfg,run,fake)).url,url);
});
test('routing requires one exact sandbox endpoint and only edits its URL once',async()=>{
 const {routeSandboxStripe}=await import('../src/lib/pms/sandbox-checkout.mjs');
 const origin='https://horseheadlodge-git-feature-horseh-da46c0-hometown-webs-projects.vercel.app';
 let row={id:'we_fixture',url:origin+'/api/webhooks/stripe',status:'enabled',livemode:true},writes=0;
 const fake=async(url,opts)=>{
  if(url.endsWith('/account'))return Response.json({id:account});
  if(opts.method==='GET')return Response.json({data:[row]});
  assert.deepEqual([...opts.body.keys()],['url']);writes++;row.url=opts.body.get('url');return Response.json(row);
 };
 assert.equal(await routeSandboxStripe({...cfg,origin},fake),'destination_review');assert.equal(writes,0);
 row.livemode=false;
 for(let i=0;i<2;i++)assert.equal(await routeSandboxStripe({...cfg,origin},fake),'destination_updated');
 assert.equal(writes,1);
});
test('sandbox fee requires the matching charge and accurate gross to net',async()=>{
 const {readTestFee}=await import('../src/lib/pms/sandbox-checkout.mjs');
 const bt={id:'txn_fixture',amount:100,net:67,fee:33,currency:'usd',source:pi.latest_charge.id};
 const fake=async url=>Response.json(url.endsWith('/account')?{id:account}:{...pi,latest_charge:{...pi.latest_charge,balance_transaction:bt}});
 assert.equal(await readTestFee(cfg,pi.id,run,fake),33);
 bt.source='ch_other';await assert.rejects(()=>readTestFee(cfg,pi.id,run,fake));
 bt.source=pi.latest_charge.id;bt.net=100;await assert.rejects(()=>readTestFee(cfg,pi.id,run,fake));
});
import {findTestEvent,refundTestPayment} from '../src/lib/pms/sandbox-checkout.mjs';
const historic={object:'event',id:'evt_fixture',livemode:false,type:'payment_intent.succeeded',data:{object:pi}};
function fixtureApi(events,posts,refunded=false){
 return async (url,opts)=>{
  const refund={id:'re_fixture',payment_intent:pi.id,charge:pi.latest_charge.id,amount:100,currency:'usd',metadata:pi.metadata,status:'succeeded'};
  if(url.endsWith('/account'))return Response.json({id:account});
  if(url.includes('/checkout/sessions/'))return Response.json(paid);
  if(url.includes('/payment_intents/'))return Response.json(refunded?{...pi,latest_charge:{...pi.latest_charge,amount_refunded:100}}:pi);
  if(url.includes('/events?'))return Response.json({data:events,has_more:false});
  if(url.includes('/refunds?'))return Response.json({data:refunded?[refund]:[],has_more:false});
  if(url.endsWith('/refunds')){
   assert.equal(opts.method,'POST');assert.equal(opts.body.get('amount'),'100');
   assert.equal(opts.headers['Idempotency-Key'],'hh-test-refund-'+run);
   posts.push(url);refunded=true;return Response.json(refund);
  }
  assert.ok(url.endsWith('/refunds/re_fixture'));assert.equal(opts.method,'GET');return Response.json(refund);
 };
}
test('history recovery requires canonical matching test event and never marks a signed receipt',async()=>{
 const check=e=>findTestEvent(cfg,run,paid.id,pi.id,1700000000000,fixtureApi([e],[]));
 assert.equal(await check(historic),'evt_fixture');
 for(const e of [{...historic,livemode:true},{...historic,account:'acct_other'},{...historic,data:{object:{...pi,amount_received:50}}}])await assert.rejects(check(e));
});
test('refund fixed test amount once then recheck by ID without a second POST',async()=>{
 const posts=[],api=fixtureApi([],posts);
 const result=await refundTestPayment(cfg,run,paid.id,pi.id,null,api);
 assert.deepEqual(result,{id:'re_fixture',verified:true});
 assert.deepEqual(await refundTestPayment(cfg,run,paid.id,pi.id,result.id,api),result);
 assert.deepEqual(await refundTestPayment(cfg,run,paid.id,pi.id,null,api),result);
 await assert.rejects(refundTestPayment(cfg,run,paid.id,'pi_wrong',null,fixtureApi([],posts)));
 assert.equal(posts.length,1);
});
