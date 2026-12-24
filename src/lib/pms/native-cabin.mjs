import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {checkoutConfig,stripeRequest,verifyAccount,validCheckoutUrl,validRunId} from './sandbox-checkout.mjs';
import {stripePaymentSnapshot} from './shadow-payment.mjs';

// A separate, explicitly isolated sandbox. Production has no native charge path.
// Existing checkout, mail, public domain and customer communications stay untouched.
export function nativeCabinConfig(env) {
 if(env.HORSEHEAD_NATIVE_CABIN_CHECKOUT!=='sandbox'||env.HORSEHEAD_NATIVE_CHECKOUT_ISOLATED!=='true'||
 env.VERCEL_ENV!=='preview'||env.HORSEHEAD_DISPOSABLE_TEST!=='true'||env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS!=='false')return null;
 const base=checkoutConfig(env),secret=env.HORSEHEAD_NATIVE_BOOKING_SIGNING_KEY??'';
 if(!base||!/[a-f0-9]{64}/i.test(secret)||secret.length!==64)return null;
 return {...base,secret};
}
const rid=v=>typeof v==='string'&&/^[a-z0-9-]{2,50}$/.test(v);
const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'[A-Za-z0-9_]{1,160}$').test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const integer=v=>Number.isSafeInteger(v);
const digest=(secret,purpose,v)=>createHmac('sha256',Buffer.from(secret,'hex')).update(purpose+'\0'+v).digest('hex');
export const guestDigest=(secret,request)=>digest(secret,'native-cabin-request',JSON.stringify(request));
export const visitorDigest=(secret,visitor)=>digest(secret,'native-cabin-visitor',visitor);
function seal(secret,purpose,payload){
 const body=Buffer.from(JSON.stringify(payload)).toString('base64url');return body+'.'+digest(secret,purpose,body);
}
function unseal(secret,purpose,value,now=Date.now()){
 if(typeof value!=='string'||value.length>18000)return null;
 const parts=value.split('.');
 if(parts.length!==2||!/^[-_A-Za-z0-9]+$/.test(parts[0])||!(/^[a-f0-9]{64}$/.test(parts[1])))return null;
 const expected=digest(secret,purpose,parts[0]);if(!timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(parts[1],'hex')))return null;
 try{const parsed=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
 return integer(parsed.exp)&&parsed.exp>now&&validRunId(parsed.id)?parsed:null;}catch{return null;}
}
export function nativeDates(input){
 if(!rid(input?.unit)||!day(input?.arrival)||!day(input?.departure)||
 input.departure<=input.arrival||!integer(input.guests)||input.guests<1||input.guests>30)return null;
 const nights=(Date.parse(input.departure)-Date.parse(input.arrival))/86400000;
 if(!integer(nights)||nights<1||nights>30)return null;
 return {unit:input.unit,arrival:input.arrival,departure:input.departure,guests:input.guests};
}
export function guestInput(input){
 const normalize=(v,max)=>typeof v==='string'&&v.trim().length<=max?v.trim():'';
 const name=normalize(input?.name,120),email=normalize(input?.email,240).toLowerCase(),phone=normalize(input?.phone,25);
 return name&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&/^[+\d(). -]{7,25}$/.test(phone)&&phone.replace(/\D/g,'').length>=7&&input?.accept===true?{name,email,phone}:null;
}
export function mintQuote(config,dates,rate,now=Date.now()){
 return seal(config.secret,'native-cabin-quote',{id:randomUUID(),exp:now+300000,...dates,
 rate:rate.rate_id,at:new Date(rate.approved_at).toISOString(),policy:rate.policy,total:Number(rate.total)});
}
export function readQuote(config,value,now=Date.now()){
 const q=unseal(config.secret,'native-cabin-quote',value,now);
 return q&&nativeDates(q)&&typeof q.rate==='string'&&/^[a-f0-9-]{36}$/i.test(q.rate)&&
 typeof q.at==='string'&&Number.isFinite(Date.parse(q.at))&&typeof q.policy==='string'&&q.policy.length>=10&&
 integer(q.total)&&q.total>0?q:null;
}
export const guestToken=(config,requestId,now=Date.now())=>seal(config.secret,'native-cabin-access',{id:requestId,exp:now+86400000});
export const readGuestToken=(config,value,now=Date.now())=>unseal(config.secret,'native-cabin-access',value,now)?.id??null;

const validSession=(s,booking,sessionId=null)=>s?.livemode===false&&id(s.id,'cs_test_')&&
 (!sessionId||s.id===sessionId)&&s.mode==='payment'&&s.client_reference_id===booking.requestId&&
 s.metadata?.horsehead_native_checkout===booking.requestId&&s.metadata?.horsehead_native_reservation===booking.bookingId&&
 s.currency==='usd'&&s.amount_total===booking.amount&&s.expires_at===booking.sessionExpires;
export async function createNativeCheckout(config,booking,fetcher=fetch){
 if(!validRunId(booking.requestId)||!validRunId(booking.bookingId)||!integer(booking.amount)||booking.amount<=0||
 !integer(booking.sessionExpires)||booking.sessionExpires<=Math.floor(Date.now()/1000)+1800)throw Error('checkout_window');
 await verifyAccount(config,fetcher);
 const body=new URLSearchParams({
  mode:'payment','payment_method_types[0]':'card','line_items[0][quantity]':'1',
  'line_items[0][price_data][currency]':'usd','line_items[0][price_data][unit_amount]':String(booking.amount),
  'line_items[0][price_data][product_data][name]':'Horsehead cabin stay (SANDBOX - NO REAL BOOKING)',
  client_reference_id:booking.requestId,'metadata[horsehead_native_checkout]':booking.requestId,
  'metadata[horsehead_native_reservation]':booking.bookingId,
  'payment_intent_data[metadata][horsehead_native_checkout]':booking.requestId,
  'payment_intent_data[metadata][horsehead_native_reservation]':booking.bookingId,
  expires_at:String(booking.sessionExpires),
  success_url:config.origin+'/book-cabin/receipt',cancel_url:config.origin+'/book-cabin/receipt',
  'automatic_tax[enabled]':'false'
 });
 const s=await stripeRequest(config,'checkout/sessions','POST',fetcher,body,'horsehead-native-'+booking.requestId);
 if(!validSession(s,booking)||s.status!=='open'||!validCheckoutUrl(s.url,s.id))throw Error('session_review');
 return {sessionId:s.id,url:s.url};
}
// Read-only recovery for a lost response/failed local attachment. No retrying
// a create from the worker and no reuse of a different guest's session. A
// truncated or ambiguous provider listing cannot prove identity or absence.
export async function findNativeCheckout(config,booking,fetcher=fetch){
 if(!validRunId(booking.requestId)||!validRunId(booking.bookingId)||!integer(booking.amount)||booking.amount<=0||!integer(booking.sessionExpires))throw Error('session_review');
 await verifyAccount(config,fetcher);
 const params=new URLSearchParams({'created[gte]':String(booking.sessionExpires-35*60),'created[lte]':String(booking.sessionExpires),limit:'100'});
 const page=await stripeRequest(config,'checkout/sessions?'+params,'GET',fetcher);
 if(page?.has_more!==false||!Array.isArray(page.data))return null;
 const related=page.data.filter(s=>s?.client_reference_id===booking.requestId||s?.metadata?.horsehead_native_checkout===booking.requestId||s?.metadata?.horsehead_native_reservation===booking.bookingId);
 if(related.length!==1||!validSession(related[0],booking))return null;
 return related[0].id;
}

/** Read the exact session binding before an inbox delivery can touch inventory.
 * @param {string|null} paymentIntent */
export async function checkNativeEventSession(config,booking,sessionId,paymentIntent=null,fetcher=fetch){
 if(!id(sessionId,'cs_test_'))return false;
 await verifyAccount(config,fetcher);
 const s=await stripeRequest(config,'checkout/sessions/'+sessionId,'GET',fetcher);
 return validSession(s,booking,sessionId)&&(!paymentIntent||id(paymentIntent,'pi_')&&s.payment_intent===paymentIntent);
}
/** @param {string|null} expectedPaymentIntent */
export async function readNativeCheckout(config,booking,sessionId,fetcher=fetch,expectedPaymentIntent=null){
 if(!validRunId(booking.requestId)||!validRunId(booking.bookingId)||!id(sessionId,'cs_test_'))throw Error('session_review');
 await verifyAccount(config,fetcher);
 const s=await stripeRequest(config,'checkout/sessions/'+sessionId,'GET',fetcher);
 if(!validSession(s,booking,sessionId)||expectedPaymentIntent&&s.payment_intent!==expectedPaymentIntent)return {state:'review',identityMismatch:true};
 if(s.status==='expired'){
  if(s.payment_status!=='unpaid'||Math.floor(Date.now()/1000)<booking.sessionExpires)return {state:'review'};
  if(s.payment_intent==null)return {state:'expired'};
  // A provider-created intent must itself be terminal and have captured
  // nothing. An in-flight/unknown payment must retain the blocked nights.
  if(!id(s.payment_intent,'pi_'))return {state:'review'};
  const canceled=await stripeRequest(config,'payment_intents/'+s.payment_intent+'?expand%5B%5D=latest_charge','GET',fetcher);
  return canceled.id===s.payment_intent&&canceled.livemode===false&&canceled.currency==='usd'&&canceled.amount===booking.amount&&
   canceled.metadata?.horsehead_native_checkout===booking.requestId&&canceled.metadata?.horsehead_native_reservation===booking.bookingId&&
   canceled.status==='canceled'&&canceled.amount_received===0&&canceled.latest_charge==null?{state:'expired'}:{state:'review'};
 }
 if(s.status==='open'&&s.payment_status==='unpaid'&&validCheckoutUrl(s.url,s.id))return {state:'open',url:s.url};
 if(s.status==='complete'&&s.payment_status==='unpaid')return {state:'not_paid'};
 if(s.status!=='complete'||s.payment_status!=='paid')return {state:'review'};
 if(!id(s.payment_intent,'pi_'))return {state:'review'};
 const pi=await stripeRequest(config,'payment_intents/'+s.payment_intent+'?expand%5B%5D=latest_charge','GET',fetcher);
 const snap=stripePaymentSnapshot(pi);
 if(pi.id!==s.payment_intent||pi.metadata?.horsehead_native_checkout!==booking.requestId||
 pi.metadata?.horsehead_native_reservation!==booking.bookingId||snap.reason)return {state:'review'};
 if(snap.disputed||snap.reversed||snap.netPaidCents!==booking.amount)
  return {state:'review',reference:pi.id,net:snap.netPaidCents,disputed:snap.disputed,reversed:snap.reversed,verifiedAt:new Date().toISOString()};
 return {state:'verified',reference:pi.id,net:snap.netPaidCents,verifiedAt:new Date().toISOString()};
}
