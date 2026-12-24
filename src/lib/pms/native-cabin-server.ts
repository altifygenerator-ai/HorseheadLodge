import {nativeWebhookTarget} from './native-cabin-events.mjs';
import {verifyTurnstile} from '@/lib/venue/turnstile.mjs';
import {database} from '@/lib/venue/db';
import {nativeCabinConfig,nativeDates,guestInput,mintQuote,readQuote,guestToken,readGuestToken,guestDigest,visitorDigest,createNativeCheckout,readNativeCheckout,findNativeCheckout,checkNativeEventSession} from './native-cabin.mjs';
import {isIP} from 'node:net';

type Config=NonNullable<ReturnType<typeof nativeCabinConfig>>;
type QuoteRow={rate_id:string;name:string;approved_at:Date;policy:string;lodging:string;cleaning:number;tax:string;total:string};
type BookingRow={booking_id:string;session_id:string|null;amount:string;expires_at:Date;unit_name:string;arrival:string;departure:string;state:string;booking_state:string;guests:number;lodging:string;cleaning:string;tax:string};
const COOKIE='hhl_native_guest';
const response=(data:unknown,status=200,extra:Record<string,string>={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer',...extra}});
const denied=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
const fail=(extra:Record<string,string>={})=>response({error:'Booking could not be verified. Do not pay again; retry the same request or contact the lodge.'},503,extra);
function config(){return nativeCabinConfig(process.env);}
const sameOrigin=(r:Request,c:Config)=>r.headers.get('origin')===c.origin;
async function input(r:Request){
 const n=Number(r.headers.get('content-length')??0);if(n>24000||!r.headers.get('content-type')?.startsWith('application/json'))throw Error('invalid_request');
 const reader=r.body?.getReader();if(!reader)throw Error('invalid_request');let size=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>24000){await reader.cancel();throw Error('invalid_request');}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function visitor(req:Request,c:Config){
 // Vercel-controlled header; do not infer from client-provided forwarding lists.
 const ip=req.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim();
 return ip&&isIP(ip)?visitorDigest(c.secret,ip):null;
}
const providerBooking=(id:string,r:BookingRow)=>({requestId:id,bookingId:r.booking_id,amount:Number(r.amount),sessionExpires:Math.floor(+r.expires_at/1000)-60});
async function get(id:string,c:Config){const [row]=await database()<BookingRow[]>`select * from pms_private.native_cabin_get(${id}::uuid,${c.account})`;return row;}
function accessCookie(c:Config,id:string){return COOKIE+'='+guestToken(c,id)+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400';}
function cookie(req:Request,c:Config){
 const token=req.headers.get('cookie')?.split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='))??[];
 return token.length===1?readGuestToken(c,token[0].slice(COOKIE.length+1)):null;
}
export async function quoteRequest(req:Request){
 const c=config();if(!c)return denied();if(!sameOrigin(req,c))return response({error:'Invalid request'},403);
 try{
 const data=await input(req),dates=nativeDates(data);if(!dates)return response({error:'Choose valid dates and guest count.'},400);
 if(!await verifyTurnstile(process.env,'cabin_quote',data.turnstileToken))return response({error:'Please complete a new security verification.'},403);
 const [rate]=await database()<QuoteRow[]>`select * from pms_private.native_cabin_quote(${dates.unit},${dates.arrival}::date,${dates.departure}::date,${dates.guests})`;
 if(!rate)return response({error:'Those dates are not available for verified direct checkout.'},409);
 return response({quote:mintQuote(c,dates,rate),name:rate.name,policy:rate.policy,dates,
 lodging:Number(rate.lodging),cleaning:Number(rate.cleaning),tax:Number(rate.tax),total:Number(rate.total),sandbox:true});
 }catch{return fail();}
}
export async function checkoutRequest(req:Request){
 const c=config();if(!c)return denied();if(!sameOrigin(req,c))return response({error:'Invalid request'},403);
 try{
 const data=await input(req),q=readQuote(c,data.quote),guest=guestInput(data),abuse=visitor(req,c);
 if(!q||!guest||!abuse)return response({error:'The quote or contact details need to be refreshed.'},400);
 if(!await verifyTurnstile(process.env,'cabin_checkout',data.turnstileToken))return response({error:'Please complete a new security verification.'},403);
 const hash=guestDigest(c.secret,{id:q.id,unit:q.unit,arrival:q.arrival,departure:q.departure,guests:q.guests,rate:q.rate,total:q.total,policy:q.policy,...guest});
 const [held]=await database()<BookingRow[]>`select * from pms_private.native_cabin_start(${q.id}::uuid,${q.unit},${q.arrival}::date,${q.departure}::date,${q.guests},
 ${q.rate}::uuid,${q.at}::timestamptz,${q.policy},${q.total}::bigint,${guest.name},${guest.email},${guest.phone},${hash},${abuse},${c.account})`;
 if(!held)return fail();
 const booking=providerBooking(q.id,held);
 let url:string;
 const recoveryCookie={'Set-Cookie':accessCookie(c,q.id)};
 try{
 if(held.session_id){
  const result=await readNativeCheckout(c,booking,held.session_id);
  if(result.state!=='open'||!result.url)return response({error:'This checkout already exists. Check its receipt; do not pay again.'},409,{'Set-Cookie':accessCookie(c,q.id)});
  url=result.url;
 }else{
  const created=await createNativeCheckout(c,booking);
  const [stored]=await database()`select pms_private.native_cabin_attach(${q.id}::uuid,${c.account},${created.sessionId}) as ok`;
  if(!stored?.ok)return fail(recoveryCookie);url=created.url;
 }
 return response({url,sandbox:true},200,recoveryCookie);
 }catch{return fail(recoveryCookie);}
 }catch(e){return ['23P01','22023','23505'].includes(String((e as {code?:string}).code))?response({error:'Availability or quote changed; choose a new stay.'},409):fail();}
}
async function reconcile(id:string,c:Config,eventIntent:string|null=null,fromDelivery=false){
 let row=await get(id,c);if(!row||row.state==='review'&&!fromDelivery)return row;
 if(!row.session_id){
  if(row.state!=='created')return row;
  const recovered=await findNativeCheckout(c,providerBooking(id,row));
  if(!recovered){
   await database()`select pms_private.native_cabin_unbound_check(${id}::uuid,${c.account})`;
   return get(id,c);
  }
  await database()`select pms_private.native_cabin_recover_attach(${id}::uuid,${c.account},${recovered})`;
  row=await get(id,c);
  if(!row?.session_id||row.session_id!==recovered)return row;
 }
 const result=await readNativeCheckout(c,providerBooking(id,row),row.session_id,fetch,eventIntent);
 if(result.identityMismatch&&fromDelivery)throw Error('session_identity_changed');
 if(result.state==='verified'&&result.reference&&result.verifiedAt&&Number.isSafeInteger(result.net)){
  await database()`select pms_private.native_cabin_confirm(${id}::uuid,${c.account},${row.session_id},${result.reference},${result.net}::bigint,${result.verifiedAt}::timestamptz)`;
 }else if(result.state==='review'&&result.reference&&result.verifiedAt&&Number.isSafeInteger(result.net)&&typeof result.disputed==='boolean'&&typeof result.reversed==='boolean'){
  await database()`select pms_private.native_cabin_risk(${id}::uuid,${c.account},${row.session_id},${result.reference},${result.net}::bigint,${result.disputed},${result.reversed},${result.verifiedAt}::timestamptz)`;
 }else{
  const note=result.state==='review'?'review':result.state==='expired'?'expired':'not_paid';
  await database()`select pms_private.native_cabin_note(${id}::uuid,${c.account},${row.session_id},${note})`;
 }
 return await get(id,c);
}
export async function receiptRequest(req:Request){
 const c=config();if(!c)return denied();if(!sameOrigin(req,c))return response({error:'Invalid request'},403);
 const id=cookie(req,c);if(!id)return denied();
 try{
  const row=await reconcile(id,c);if(!row)return denied();
  // No customer profile, contact fields, provider reference, or other reservations.
  const confirmed=row.state==='confirmed'&&row.booking_state==='confirmed';
  return response({state:confirmed?'confirmed':row.state==='confirmed'?'review':row.state,unit:row.unit_name,arrival:row.arrival,departure:row.departure,
  total:Number(row.amount),lodging:Number(row.lodging),cleaning:Number(row.cleaning),tax:Number(row.tax),guests:row.guests,sandbox:true});
 }catch{return fail();}
}
type NativeDelivery={account_id:string;event_id:string;event_type:string;entity_id:string};
async function reviewNativeDelivery(event:NativeDelivery,c:Config){
 let outcome='review',bookingId:string|null=null;
 try{
  const target=await nativeWebhookTarget(c,event);
  if(target.outcome!=='target')outcome=target.outcome;
  else if(target.requestId&&target.bookingId){
   const row=await get(target.requestId,c);
   // Provider tags alone are not an authorization to insert a booking or
   // attach to another account. Resolve the existing canonical ledger first.
   if(row&&row.booking_id===target.bookingId){
    bookingId=row.booking_id;
    const booking=providerBooking(target.requestId,row);
    const session=row.session_id??target.sessionId??await findNativeCheckout(c,booking);
    if(!session)outcome='retry';
    else if((!target.sessionId||session===target.sessionId)&&await checkNativeEventSession(c,booking,session,target.paymentIntent??null)){
     if(!row.session_id)await database()`select pms_private.native_cabin_recover_attach(${target.requestId}::uuid,${c.account},${session})`;
     const attached=await get(target.requestId,c);
     if(attached?.session_id===session){
      const result=await reconcile(target.requestId,c,target.paymentIntent??null,true);
      outcome=!result||result.state==='review'?'review':'checked';
     }
    }
   }
  }
 }catch{outcome='retry';}
 await database()`select pms_private.native_cabin_delivery_record(${c.account},${event.event_id},${outcome},${bookingId}::uuid)`;
 return outcome;
}
export async function workerRequest(req:Request){
 const c=config();if(!c)return denied();
 const {sameSecret}=await import('@/lib/venue/access');
 if(!sameSecret(req.headers.get('authorization')?.replace(/^Bearer /i,'')??'',process.env.CRON_SECRET))return new Response(null,{status:401});
 let checked=0,errors=0,deliveries=0;
 const deadline=Date.now()+20000;
 try{
  for(const event of await database()<NativeDelivery[]>`select * from pms_private.native_cabin_delivery_candidates(${c.account})`){
   if(Date.now()>deadline)break;
   try{const result=await reviewNativeDelivery(event,c);deliveries++;if(result==='retry')errors++;}catch{errors++;}
  }
  for(const row of await database()<({id:string})[]>`select * from pms_private.native_cabin_pending(${c.account})`){if(Date.now()>deadline)break;try{await reconcile(row.id,c);checked++;}catch{errors++;}}
  return response({checked,deliveries,errors},errors?503:200);
 }catch{return fail();}
}
