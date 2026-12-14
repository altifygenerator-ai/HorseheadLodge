import {Buffer} from "node:buffer";
import {createCipheriv,createDecipheriv,randomBytes,createHash,timingSafeEqual,createHmac} from 'node:crypto';
export const oauthState=()=>randomBytes(32).toString('base64url');
export const stateHash=value=>createHash('sha256').update(value).digest('hex');
export function matchingState(a,b) {
 if(typeof a!=='string'||typeof b!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(a)||!/^[A-Za-z0-9_-]{43}$/.test(b))return false;
 return timingSafeEqual(Buffer.from(a),Buffer.from(b));
}
export function stagingOrigin(value) {
 const url=new URL(value);
 if(url.protocol!=='https:'||url.origin!==value||!url.hostname.endsWith('.vercel.app')||url.username||url.password)throw Error('Invalid staging origin');
 return url.origin;
}
function keyBytes(key) {
 if(typeof key!=='string'||!/^[a-fA-F0-9]{64}$/.test(key))throw Error('Invalid token encryption key');
 return Buffer.from(key,'hex');
}
export function sealTokens(value,key,realm) {
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyBytes(key),iv);
 cipher.setAAD(Buffer.from('horsehead:qbo:sandbox:'+realm));
 const body=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
 return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),body.toString('base64url')].join('.');
}
export function openTokens(value,key,realm) {
 const [version,iv,tag,body,...extra]=value.split('.');
 if(version!=='v1'||extra.length||!iv||!tag||!body)throw Error('Invalid token envelope');
 const decipher=createDecipheriv('aes-256-gcm',keyBytes(key),Buffer.from(iv,'base64url'));
 decipher.setAAD(Buffer.from('horsehead:qbo:sandbox:'+realm));decipher.setAuthTag(Buffer.from(tag,'base64url'));
 return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body,'base64url')),decipher.final()]).toString('utf8'));
}
export function qboAuthorizationUrl(clientId,origin,state) {
 const url=new URL('https://appcenter.intuit.com/connect/oauth2');
 url.search=new URLSearchParams({client_id:clientId,response_type:'code',scope:'com.intuit.quickbooks.accounting',redirect_uri:stagingOrigin(origin)+'/api/quickbooks/callback',state}).toString();
 return url.toString();
}
export function validateTokenResponse(data) {
 if(!data||typeof data.access_token!=='string'||!data.access_token||typeof data.refresh_token!=='string'||!data.refresh_token||
   !Number.isSafeInteger(data.expires_in)||data.expires_in<=0||data.expires_in>86400||
   !Number.isSafeInteger(data.x_refresh_token_expires_in)||data.x_refresh_token_expires_in<=0||data.x_refresh_token_expires_in>315360000)
  throw Error('Invalid token response');
 return {access_token:data.access_token,refresh_token:data.refresh_token,expires_in:data.expires_in,x_refresh_token_expires_in:data.x_refresh_token_expires_in};
}
export async function stripeReadOnlyProbe(key,expectedAccount,mode='sandbox',fetcher=fetch) {
 const prefix=mode==='sandbox'?/^(sk|rk)_test_/:mode==='shadow'?/^(sk|rk)_live_/:null;
 if(!prefix||!prefix.test(key??'')||!/^acct_[A-Za-z0-9]+$/.test(expectedAccount??''))return 'not_configured';
 try {
  const response=await fetcher('https://api.stripe.com/v1/account',{method:'GET',headers:{Authorization:'Bearer '+key},cache:'no-store',signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!response.ok)return 'authorization_failed';
  const account=await response.json();
  return account.id===expectedAccount?'verified_read_only':'account_mismatch';
 } catch{return 'unavailable';}
}

/** Read-only authentication; no completion or token usage. */
export async function openAIReadOnlyProbe(key,fetcher=fetch,model=/** @type {string|null} */ (null)) {
 if(typeof key!=='string'||!key.startsWith('sk-')||key.trim()!==key)return 'not_configured';
 try{
  const response=await fetcher('https://api.openai.com/v1/models',{method:'GET',headers:{Authorization:'Bearer '+key},cache:'no-store',signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!response.ok)return response.status===429?'rate_limited':response.status===401||response.status===403?'authorization_failed':'unavailable';
  const data=await response.json();
  if(!Array.isArray(data?.data))return 'unavailable';
  if(model===null)return 'verified_read_only';
  if(!model)return 'authenticated_model_not_configured';
  return data.data.some(item=>item.id===model)?'authenticated_model_listed':'authenticated_model_not_listed';
 }catch{return 'unavailable';}
}

/**
 * Signed synthetic transport probes. Use unsupported event types deliberately,
 * so successful requests are acknowledged but cannot create inbox rows,
 * provider transactions, or booking/payment/customer records.
 * Only an actual provider event can establish provider delivery.
 */
export async function sandboxWebhookTransportProbes(env,fetcher=fetch) {
 const disabled={stripe_webhook_transport:'disabled',quickbooks_webhook_transport:'disabled'};
 if(env.HORSEHEAD_WEBHOOK_INGEST_MODE!=='sandbox'||env.NEXT_PUBLIC_SITE_LIVE!=='false'||
    env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE!=='false'||env.HORSEHEAD_SEND_MODE!=='shadow'||
    env.HORSEHEAD_SMS_MODE!=='shadow')return disabled;
 let origin;
 try{origin=stagingOrigin(env.HORSEHEAD_PUBLIC_URL??'');}catch{return disabled;}
 const nonce=randomBytes(12).toString('hex'),time=Math.floor(Date.now()/1000);
 const stripeAccount=env.STRIPE_SANDBOX_ACCOUNT_ID??'',stripeSecret=env.STRIPE_WEBHOOK_SECRET??'';
 const realm=env.QUICKBOOKS_SANDBOX_REALM_ID??'',qboSecret=env.QUICKBOOKS_WEBHOOK_VERIFIER??'';
 async function probe(path,header,raw,signature) {
  try{
   const post=value=>fetcher(origin+path,{method:'POST',headers:{'content-type':'application/json',[header]:value},body:raw,cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(8000)});
   const [valid,invalid]=await Promise.all([post(signature),post('invalid')]);
   if(valid.status===200&&invalid.status===401)return 'signed_transport_verified';
   if([301,302,303,307,308,401,403].includes(valid.status))return 'access_or_signature_blocked';
   if(valid.status===503)return 'receiver_disabled_or_unavailable';
   return 'unexpected_response';
  }catch{return 'unavailable';}
 }
 const stripe=JSON.stringify({object:'event',id:'evt_horsehead_probe_'+nonce,type:'horsehead.diagnostics',livemode:false,account:stripeAccount,data:{object:{id:'diagnostic_'+nonce}}});
 const qbo=JSON.stringify([{specversion:'1.0',id:'horsehead_probe_'+nonce,type:'qbo.horseheaddiagnostic.update.v1',intuitaccountid:realm,intuitentityid:'0'}]);
 const [stripeStatus,qboStatus]=await Promise.all([
  stripeSecret.startsWith('whsec_')&&/^acct_[A-Za-z0-9]+$/.test(stripeAccount)?probe('/api/webhooks/stripe','stripe-signature',stripe,'t='+time+',v1='+createHmac('sha256',stripeSecret).update(time+'.'+stripe).digest('hex')):'not_configured',
  qboSecret&&/^\d{1,40}$/.test(realm)?probe('/api/webhooks/quickbooks','intuit-signature',qbo,createHmac('sha256',qboSecret).update(qbo).digest('base64')):'not_configured'
 ]);
 return {stripe_webhook_transport:stripeStatus,quickbooks_webhook_transport:qboStatus};
}
