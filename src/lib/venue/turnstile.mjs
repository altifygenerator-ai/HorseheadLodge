// Server-only configuration/verification; never import into client code.
const endpoint='https://challenges.cloudflare.com/turnstile/v0/siteverify';
const dummySites=new Set(['1x00000000000000000000AA','2x00000000000000000000AB','1x00000000000000000000BB','2x00000000000000000000BB','3x00000000000000000000FF']);
const dummySecrets=new Set(['1x0000000000000000000000000000000AA','2x0000000000000000000000000000000AA','3x0000000000000000000000000000000AA']);
const actions=new Set(['cabin_quote','cabin_checkout','event_inquiry','tour_booking']);
const validHostname=h=>typeof h==='string'&&h.length<=253&&h.includes('.')&&h===h.toLowerCase()&&h.split('.').every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(p))&&!/^[\d.]+$/.test(h)&&!h.endsWith('.localhost');
const tokenShape=t=>typeof t==='string'&&t.length>0&&t.length<=2048&&!/\s/.test(t);
const validKey=k=>typeof k==='string'&&/^[a-zA-Z0-9_-]{20,200}$/.test(k);
/** @returns {{mode:'off'|'test'|'live'|'invalid',siteKey?:string,secret?:string,hostname?:string}} */
export function turnstileConfig(env){
 const {HORSEHEAD_TURNSTILE_MODE:mode,HORSEHEAD_TURNSTILE_SITE_KEY:siteKey,HORSEHEAD_TURNSTILE_SECRET_KEY:secret,HORSEHEAD_TURNSTILE_HOSTNAME:hostname,HORSEHEAD_TURNSTILE_ISOLATED:isolated}=env;
 const hasSettings=[siteKey,secret,hostname,isolated].some(v=>v!==undefined&&v!=='');
 // Unconfigured is intentionally off. Partial configuration or a typo is
 // not a bypass. Explicit off requires no dangling keys or other settings.
 if((mode===undefined||mode===''||mode==='off')&&!hasSettings)return {mode:'off'};
 if(mode==='test'&&env.VERCEL_ENV==='preview'&&env.HORSEHEAD_DISPOSABLE_TEST==='true'&&isolated==='true'&&
 env.NEXT_PUBLIC_SITE_LIVE==='false'&&env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false'&&env.HORSEHEAD_SEND_MODE==='shadow'&&env.HORSEHEAD_SMS_MODE==='shadow'&&
 dummySites.has(siteKey)&&dummySecrets.has(secret)&&!hostname)return {mode:'test',siteKey,secret};
 if(mode==='live'&&env.VERCEL_ENV==='production'&&validKey(siteKey)&&validKey(secret)&&!dummySites.has(siteKey)&&!dummySecrets.has(secret)&&validHostname(hostname)&&(!isolated||isolated==='false')&&env.HORSEHEAD_DISPOSABLE_TEST!=='true')
 return {mode:'live',siteKey,secret,hostname};
 return {mode:'invalid'};
}
/** @returns {{mode:'off'|'test'|'live'|'invalid',siteKey?:string}} */
export function turnstilePublic(env){
 const config=turnstileConfig(env);
 return config.mode==='live'||config.mode==='test'?{mode:config.mode,siteKey:config.siteKey}:{mode:config.mode};
}
export async function verifyTurnstile(env,action,token,fetcher=fetch,now=Date.now()){
 const config=turnstileConfig(env);
 if(!actions.has(action))return false;
 if(config.mode==='off')return true;
 if(config.mode==='invalid'||!tokenShape(token))return false;
 if(config.mode==='test'&&token!=='XXXX.DUMMY.TOKEN.XXXX')return false;
 if(config.mode==='live'&&token==='XXXX.DUMMY.TOKEN.XXXX')return false;
 try{
  const response=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:config.secret,response:token}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!response.ok)return false;
  const d=await response.json();
  if(d?.success!==true||!Array.isArray(d['error-codes'])||d['error-codes'].length!==0)return false;
  // Official test Siteverify cannot attest the action/real hostname and always
  // returns a synthetic timestamp/example.com. Allow this only with dummy
  // credentials in an explicitly disposable shadow preview.
  if(config.mode==='test')return d.hostname==='example.com'&&d.action===undefined&&d.cdata===undefined;
  const at=typeof d.challenge_ts==='string'?Date.parse(d.challenge_ts):NaN;
  // Siteverify also rejects replay; never cache successes or retry spent tokens.
  return d.hostname===config.hostname&&d.action===action&&Number.isFinite(at)&&at<=now+5000&&now-at<=300000;
 }catch{return false;}
}
