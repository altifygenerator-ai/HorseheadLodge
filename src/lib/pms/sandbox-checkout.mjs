import {stagingOrigin} from './sandbox-provider.mjs';
import {stripePaymentSnapshot} from './shadow-payment.mjs';
export const TEST_AMOUNT=100;
export const validRunId=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'[A-Za-z0-9_]{1,160}$').test(v);
export function checkoutConfig(env) {
 if(env.HORSEHEAD_SANDBOX_CHECKOUT!=='true'||env.HORSEHEAD_STRIPE_PROBE_MODE!=='sandbox'||env.HORSEHEAD_WEBHOOK_INGEST_MODE!=='sandbox'||env.HORSEHEAD_SEND_MODE!=='shadow'||env.HORSEHEAD_SMS_MODE!=='shadow'||env.NEXT_PUBLIC_SITE_LIVE!=='false'||env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE!=='false')return null;
 const key=env.STRIPE_SECRET_KEY??'',account=env.STRIPE_SANDBOX_ACCOUNT_ID??'';
 if(!/^(sk|rk)_test_/.test(key)||!/^acct_[A-Za-z0-9]+$/.test(account))return null;
 try{return {key,account,origin:stagingOrigin(env.HORSEHEAD_PUBLIC_URL??'')};}catch{return null;}
}
export async function stripeRequest(config,path,method,fetcher,body,idem) {
 if(!/^(sk|rk)_test_/.test(config.key)||!/^acct_[A-Za-z0-9]+$/.test(config.account))throw Error('sandbox_only');
 const headers={Authorization:'Bearer '+config.key,'Stripe-Version':'2022-11-15'};
 if(method==='POST'){headers['Content-Type']='application/x-www-form-urlencoded';headers['Idempotency-Key']=idem;}
 const response=await fetcher('https://api.stripe.com/v1/'+path,{method,headers,body,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!response.ok){
  const error=await response.json().then(r=>r?.error).catch(()=>null);
  const stage=method==='POST'?'session':'read';
  const code=['parameter_missing','parameter_unknown','parameter_invalid_integer','invalid_request_error','account_invalid','payment_method_unactivated','resource_missing','idempotency_error','api_key_expired'].find(c=>c===error?.code||c===error?.type);
  const field=['mode','currency','line_items','success_url','cancel_url','payment_method_types','automatic_tax','payment_intent_data'].find(k=>error?.param===k||error?.param?.startsWith?.(k+'['));
  throw Error(['stripe',stage,response.status,code,field].filter(Boolean).join('_'));
 }
 return response.json();
}
export async function verifyAccount(config,fetcher){
 const account=await stripeRequest(config,'account','GET',fetcher);
 if(account.id!==config.account)throw Error('account_mismatch');
}
// Stripe returns /g/pay/ on this sandbox and /c/pay/ on older fixtures.
// Require the exact test session as well as the canonical hosted origin.
export function validCheckoutUrl(value,sessionId=null) {
 try{
  const u=new URL(value);
  const match=/^\/(?:c|g)\/pay\/(cs_test_[A-Za-z0-9_]{1,160})$/.exec(u.pathname);
  return u.protocol==='https:'&&u.hostname==='checkout.stripe.com'&&!u.port&&!u.username&&!u.password&&
    !!match&&(!sessionId||match[1]===sessionId);
 }catch{return false;}
}
export function validateCheckoutSession(session,runId,sessionId=null){
 return validRunId(runId)&&session?.livemode===false&&id(session.id,'cs_test_')&&(!sessionId||session.id===sessionId)&&session.mode==='payment'&&session.client_reference_id===runId&&session.metadata?.horsehead_test_run===runId&&session.currency==='usd'&&session.amount_total===TEST_AMOUNT;
}
export async function createTestCheckout(config,runId,fetcher=fetch){
 if(!validRunId(runId))throw Error('invalid_test_run');
 const origin=stagingOrigin(config.origin);
 await verifyAccount(config,fetcher);
 const body=new URLSearchParams({
  mode:'payment','payment_method_types[0]':'card','line_items[0][quantity]':'1',
  'line_items[0][price_data][currency]':'usd','line_items[0][price_data][unit_amount]':String(TEST_AMOUNT),
  'line_items[0][price_data][product_data][name]':'Horsehead integration test - NOT A BOOKING',
  client_reference_id:runId,'metadata[horsehead_test_run]':runId,
  'payment_intent_data[metadata][horsehead_test_run]':runId,
  success_url:origin+'/operations/integrations?result=checkout_returned',
  cancel_url:origin+'/operations/integrations?result=checkout_canceled',
  'automatic_tax[enabled]':'false'
 });
 const session=await stripeRequest(config,'checkout/sessions','POST',fetcher,body,'horsehead-sandbox-'+runId);
 if(!validateCheckoutSession(session,runId))throw Error('checkout_identity_review');
 if(session.status!=='open')throw Error('checkout_not_open');
 if(!validCheckoutUrl(session.url,session.id))throw Error('checkout_url_review');
 return {sessionId:session.id,url:session.url};
}
export async function readTestCheckout(config,runId,sessionId,fetcher=fetch){
 if(!validRunId(runId)||!id(sessionId,'cs_test_'))throw Error('invalid_test_run');
 await verifyAccount(config,fetcher);
 const session=await stripeRequest(config,'checkout/sessions/'+sessionId,'GET',fetcher);
 if(!validateCheckoutSession(session,runId,sessionId))return {outcome:'review',reason:'checkout_identity_review',paymentIntentId:null};
 if(session.status==='expired')return {outcome:'expired',reason:'session_expired',paymentIntentId:null};
 if(session.status!=='complete'||session.payment_status!=='paid')return {outcome:'not_paid',reason:'payment_not_completed',paymentIntentId:null};
 if(!id(session.payment_intent,'pi_'))return {outcome:'review',reason:'missing_payment_intent',paymentIntentId:null};
 const pi=await stripeRequest(config,'payment_intents/'+session.payment_intent+'?expand%5B%5D=latest_charge','GET',fetcher);
 const snapshot=stripePaymentSnapshot(pi);
 if(pi.id!==session.payment_intent||pi.metadata?.horsehead_test_run!==runId||snapshot.reason||snapshot.disputed||snapshot.reversed||snapshot.netPaidCents!==TEST_AMOUNT)
 return {outcome:'review',reason:snapshot.reason??'payment_identity_or_amount_review',paymentIntentId:null};
 return {outcome:'paid_waiting_webhook',reason:'canonical_test_payment_verified',paymentIntentId:pi.id};
}
export function reconcileTestDelivery(result,receipt) {
 if(result.outcome!=='paid_waiting_webhook')return result;
 return receipt?{...result,outcome:'verified',reason:'signed_delivery_and_canonical_payment_verified'}:result;
}

// Change only the existing sandbox destination. Never create endpoints or rotate keys.
export async function routeSandboxStripe(config,fetcher=fetch){
 const from='https://horseheadlodge-git-feature-horseh-da46c0-hometown-webs-projects.vercel.app/api/webhooks/stripe';
 const to='https://jfvogwrrvvgzllnrxkgn.supabase.co/functions/v1/horsehead-sandbox/stripe';
 if(config.origin+'/api/webhooks/stripe'!==from)throw Error('wrong_origin');
 await verifyAccount(config,fetcher);
 const list=async()=>{const page=await stripeRequest(config,'webhook_endpoints?limit=100','GET',fetcher);
  if(page.has_more||!Array.isArray(page.data))throw Error('check_endpoint_list');
  return page.data.filter(e=>[from,to].includes(e.url));
 };
 const rows=await list(),row=rows[0];
 if(rows.length!==1||row.livemode!==false||row.status!=='enabled'||!id(row.id,'we_'))return 'destination_review';
 if(row.url===from){
  const updated=await stripeRequest(config,'webhook_endpoints/'+row.id,'POST',fetcher,new URLSearchParams({url:to}),'horsehead-sandbox-route-'+row.id);
  if(updated.id!==row.id||updated.url!==to||updated.livemode!==false)return 'destination_review';
 }
 const check=await list();
 return check.length===1&&check[0].url===to&&check[0].id===row.id&&check[0].livemode===false&&check[0].status==='enabled'?'destination_updated':'destination_review';
}

// Fee evidence is independent of payment allocation and bank settlement.
export async function readTestFee(config,piId,runId,fetcher=fetch){
 if(!id(piId,'pi_')||!validRunId(runId))throw Error('invalid_test_run');
 await verifyAccount(config,fetcher);
 const pi=await stripeRequest(config,'payment_intents/'+piId+'?expand%5B%5D=latest_charge.balance_transaction','GET',fetcher);
 const snapshot=stripePaymentSnapshot(pi);
 if(pi.id!==piId||pi.metadata?.horsehead_test_run!==runId||snapshot.reason||snapshot.disputed||snapshot.reversed||snapshot.netPaidCents!==TEST_AMOUNT)throw Error('payment_review');
 const ch=pi.latest_charge,bt=ch.balance_transaction;
 if(!bt)return null;
 if(!id(bt.id,'txn_')||bt.source!==ch.id||bt.currency!=='usd'||bt.amount!==100||!Number.isSafeInteger(bt.fee)||bt.fee<0||bt.fee>100||bt.net!==100-bt.fee)throw Error('fee_review');
 return bt.fee;
}

// Historical Stripe API evidence has no webhook signature. Never enqueue it as a receipt.
export async function findTestEvent(config,run,session,pi,created,fetcher=fetch){
 const current=await readTestCheckout(config,run,session,fetcher);
 if(!id(pi,'pi_')||current.paymentIntentId!==pi||!Number.isSafeInteger(created))throw Error('unmatched_payment');
 const params=new URLSearchParams({type:'payment_intent.succeeded',limit:'100','created[gte]':String(Math.floor(created/1000)-60)});
 for(let page=0;page<3;page++){
  const list=await stripeRequest(config,'events?'+params,'GET',fetcher);
  if(!Array.isArray(list.data))throw Error('event_history_invalid');
  const event=list.data.find(e=>e.object==='event'&&id(e.id,'evt_')&&e.type==='payment_intent.succeeded'&&e.livemode===false&&
   (!e.account||e.account===config.account)&&e.data?.object?.id===pi);
  if(event){
   const p=event.data.object;
   if(p.livemode!==false||p.metadata?.horsehead_test_run!==run||p.amount_received!==100||p.currency!=='usd'||p.status!=='succeeded')throw Error('historic_identity_review');
   return event.id;
  }
  if(!list.has_more)break;
  const last=list.data.at(-1)?.id;
  if(!id(last,'evt_'))throw Error('invalid_cursor');
  params.set('starting_after',last);
 }
 throw Error('event_missing');
}

export async function refundTestPayment(config,run,session,pi,existing,fetcher=fetch){
 if(!validRunId(run)||!id(pi,'pi_')||!id(session,'cs_test_'))throw Error('invalid_test_run');
 // Recover a successful POST whose response was lost before saving its ID.
 if(!existing){
  await verifyAccount(config,fetcher);
  const list=await stripeRequest(config,'refunds?payment_intent='+pi+'&limit=2','GET',fetcher);
  if(!Array.isArray(list.data)||list.has_more||list.data.length>1)throw Error('refund_list_review');
  if(list.data.length){
   existing=list.data[0]?.id;
   if(!id(existing,'re_'))throw Error('refund_list_review');
  }
 }
 let refund;
 if(existing){
  if(!id(existing,'re_'))throw Error('invalid_refund');
  await verifyAccount(config,fetcher);
  refund=await stripeRequest(config,'refunds/'+existing,'GET',fetcher);
 }else{
  const before=await readTestCheckout(config,run,session,fetcher);
  if(before.paymentIntentId!==pi||before.outcome!=='paid_waiting_webhook')throw Error('refund_blocked');
  const body=new URLSearchParams({payment_intent:pi,amount:'100','metadata[horsehead_test_run]':run});
  refund=await stripeRequest(config,'refunds','POST',fetcher,body,'hh-test-refund-'+run);
 }
 if(!id(refund.id,'re_')||(existing&&refund.id!==existing)||refund.payment_intent!==pi||refund.metadata?.horsehead_test_run!==run||
   refund.amount!==100||refund.currency!=='usd'||!id(refund.charge,'ch_'))throw Error('refund_identity_review');
 const after=await stripeRequest(config,'payment_intents/'+pi+'?expand%5B%5D=latest_charge','GET',fetcher);
 const snap=stripePaymentSnapshot(after);
 const verified=refund.status==='succeeded'&&after.metadata?.horsehead_test_run===run&&snap.reference===pi&&after.latest_charge?.id===refund.charge&&
   after.amount===100&&!snap.reason&&!snap.disputed&&snap.reversed&&snap.netPaidCents===0;
 return {id:refund.id,verified};
}
