// Node preload for a local, disposable HTTP test only. No provider traffic.
const db=new URL(process.env.DATABASE_URL??'http://invalid');
if(db.hostname!=='127.0.0.1'||db.pathname!=='/native_cabin_http_fixture'||process.env.STRIPE_SECRET_KEY!=='sk_test_native_fixture'||process.env.HORSEHEAD_DISPOSABLE_TEST!=='true')throw Error('Native fixture only');
const original=globalThis.fetch, sessions=new Map(), piReads=new Map();
globalThis.fetch=async function(input,init={}){
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 if(url.hostname==='challenges.cloudflare.com'){
  const b=JSON.parse(init.body);if(url.href!=='https://challenges.cloudflare.com/turnstile/v0/siteverify'||init.method!=='POST'||b.secret!=='1x0000000000000000000000000000000AA')throw Error('Unexpected Turnstile fixture request');
  return Response.json(b.response==='XXXX.DUMMY.TOKEN.XXXX'?{success:true,hostname:'example.com',challenge_ts:'2022-02-28T15:14:30.096Z','error-codes':[]}:{success:false,'error-codes':['invalid-input-response']});
 }
 if(url.hostname!=='api.stripe.com'){if(['127.0.0.1','localhost'].includes(url.hostname))return original(input,init);throw Error('No external network in checkout fixture');}
 if(url.protocol!=='https:'||!url.pathname.startsWith('/v1/')||new Headers(init.headers).get('authorization')!=='Bearer sk_test_native_fixture')throw Error('Unexpected Stripe fixture request');
 if(url.pathname==='/v1/account')return Response.json({id:'acct_nativefixture'});
 if(url.pathname==='/v1/checkout/sessions'&&init.method==='POST'){
  const b=new URLSearchParams(init.body),existing=[...sessions.values()].find(s=>s.client_reference_id===b.get('client_reference_id')),id=existing?.id||'cs_test_native_fixture_'+(sessions.size+1);
  const s={id,livemode:false,mode:'payment',status:'open',payment_status:'unpaid',currency:'usd',
   amount_total:Number(b.get('line_items[0][price_data][unit_amount]')),client_reference_id:b.get('client_reference_id'),
   expires_at:Number(b.get('expires_at')),
   metadata:{horsehead_native_checkout:b.get('metadata[horsehead_native_checkout]'),horsehead_native_reservation:b.get('metadata[horsehead_native_reservation]')},
   url:'https://checkout.stripe.com/g/pay/'+id};
  sessions.set(id,s);
  // Simulate an accepted Stripe request whose response was lost before the
  // application received the session ID. Never create a second session.
  if(id.endsWith('_2')&&!existing)return Response.json({error:{code:'api_error'}},{status:503});
  return Response.json(s);
 }
 if(url.pathname==='/v1/checkout/sessions'&&init.method==='GET')return Response.json({data:[...sessions.values()],has_more:false});
 if(url.pathname==='/v1/checkout/sessions/cs_test_transient')return Response.json({error:{code:'api_error'}},{status:503});
 if(url.pathname==='/v1/checkout/sessions/cs_test_unrelated')return Response.json({id:'cs_test_unrelated',livemode:false,metadata:{}});
 if(url.pathname==='/v1/charges/ch_native_fixture_1')return Response.json({id:'ch_native_fixture_1',livemode:false,payment_intent:'pi_native_fixture_1'});
 if(url.pathname==='/v1/disputes/dp_native_fixture_1')return Response.json({id:'dp_native_fixture_1',livemode:false,payment_intent:'pi_native_fixture_1',charge:'ch_native_fixture_1'});
 if(url.pathname.startsWith('/v1/checkout/sessions/')){
  const id=url.pathname.split('/').pop(),s=sessions.get(id);if(!s)throw Error('Fixture session absent');
  return Response.json({...s,status:'complete',payment_status:'paid',payment_intent:'pi_native_fixture_'+id.split('_').pop()});
 }
 if(url.pathname.startsWith('/v1/payment_intents/pi_native_fixture_')){
  const id=url.pathname.split('/').pop(),s=sessions.get('cs_test_native_fixture_'+id.split('_').pop());if(!s)throw Error('Fixture session absent');
  const reads=(piReads.get(id)||0)+1;piReads.set(id,reads);
  const refunded=id.endsWith('_1')&&reads>=3?500:0;
  return Response.json({id,livemode:false,status:'succeeded',currency:'usd',amount:s.amount_total,amount_received:s.amount_total,metadata:s.metadata,
    latest_charge:{id:'ch_native_fixture_'+id.split('_').pop(),livemode:false,payment_intent:id,currency:'usd',paid:true,captured:true,status:'succeeded',
    amount_captured:s.amount_total,amount_refunded:refunded,disputed:false}});
 }
 throw Error('Unexpected Stripe fixture endpoint');
};
