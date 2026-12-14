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
async function stripeRequest(config,path,method,fetcher,body,idem) {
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
async function verifyAccount(config,fetcher){
 const account=await stripeRequest(config,'account','GET',fetcher);
 if(account.id!==config.account)throw Error('account_mismatch');
}
export function checkoutShape(value,sessionId){
 try{
  const u=new URL(value);
  if(u.protocol!=='https:'||u.port||u.username||u.password)return 'unsafe';
  const host=u.hostname.endsWith('.stripe.com')&&/^[a-z.-]{1,55}$/.test(u.hostname)?u.hostname.replaceAll('.','_'):'custom';
  const shape=u.pathname.split('/').filter(Boolean).map(x=>x===sessionId?'session':/^[a-z]{1,8}$/.test(x)?x:'opaque').slice(0,4).join('_');
  return host+'_path_'+shape;
 }catch{return 'missing';}
}
export function validCheckoutUrl(value) {
 try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='checkout.stripe.com'&&!u.port&&!u.username&&!u.password&&u.pathname.startsWith('/c/pay/');}catch{return false;}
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
 if(!validCheckoutUrl(session.url))throw Error('checkout_url_review_'+checkoutShape(session.url,session.id));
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
