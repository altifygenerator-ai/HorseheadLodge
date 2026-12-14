import {createCipheriv,createDecipheriv,randomBytes,createHash,timingSafeEqual} from 'node:crypto';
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
