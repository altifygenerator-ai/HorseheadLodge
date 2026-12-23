import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {turnstileConfig,turnstilePublic,verifyTurnstile} from '../src/lib/venue/turnstile.mjs';
const testEnv={HORSEHEAD_TURNSTILE_MODE:'test',VERCEL_ENV:'preview',HORSEHEAD_DISPOSABLE_TEST:'true',HORSEHEAD_TURNSTILE_ISOLATED:'true',NEXT_PUBLIC_SITE_LIVE:'false',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false',HORSEHEAD_SEND_MODE:'shadow',HORSEHEAD_SMS_MODE:'shadow',HORSEHEAD_TURNSTILE_SITE_KEY:'1x00000000000000000000AA',HORSEHEAD_TURNSTILE_SECRET_KEY:'1x0000000000000000000000000000000AA'};
const live={HORSEHEAD_TURNSTILE_MODE:'live',VERCEL_ENV:'production',HORSEHEAD_TURNSTILE_SITE_KEY:'synthetic_live_site_key_only',HORSEHEAD_TURNSTILE_SECRET_KEY:'synthetic_live_secret_key_only',HORSEHEAD_TURNSTILE_HOSTNAME:'lodge.example.org'};
const fail=()=>{throw Error('No network expected')};
const now=Date.now(),result={success:true,hostname:'lodge.example.org',action:'cabin_checkout',challenge_ts:new Date(now).toISOString(),'error-codes':[]};
const mock=v=>async(url,req)=>{assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');assert.equal(req.method,'POST');assert.equal(req.redirect,'error');return Response.json(v);};
test('unconfigured is off; partial, typo, test keys in prod and live keys in preview fail closed',async()=>{
 assert.equal(turnstileConfig({}).mode,'off');assert.equal(await verifyTurnstile({},'cabin_quote',null,fail),true);
 for(const e of [{HORSEHEAD_TURNSTILE_MODE:'bad'},{HORSEHEAD_TURNSTILE_SITE_KEY:'foo'},{HORSEHEAD_TURNSTILE_MODE:'live'},{HORSEHEAD_TURNSTILE_MODE:'off',HORSEHEAD_TURNSTILE_SECRET_KEY:'foo'},{...testEnv,VERCEL_ENV:'production'},{...testEnv,HORSEHEAD_DISPOSABLE_TEST:'false'},{...testEnv,HORSEHEAD_TURNSTILE_ISOLATED:'false'},{...testEnv,HORSEHEAD_SEND_MODE:'live'},{...testEnv,NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'true'},{...live,VERCEL_ENV:'preview'},{...live,HORSEHEAD_TURNSTILE_SITE_KEY:testEnv.HORSEHEAD_TURNSTILE_SITE_KEY},{...live,HORSEHEAD_TURNSTILE_SECRET_KEY:testEnv.HORSEHEAD_TURNSTILE_SECRET_KEY},{...live,HORSEHEAD_TURNSTILE_HOSTNAME:'https://lodge.example.org'}]){
 assert.equal(turnstileConfig(e).mode,'invalid');assert.equal(await verifyTurnstile(e,'cabin_quote','anything',fail),false);}
 assert.deepEqual(turnstilePublic(live),{mode:'live',siteKey:live.HORSEHEAD_TURNSTILE_SITE_KEY});
});
test('fixture validation accepts official dummy shape only in isolated testing',async()=>{
 const d={success:true,hostname:'example.com',challenge_ts:'2022-02-28T15:14:30.096Z','error-codes':[]},token='XXXX.DUMMY.TOKEN.XXXX';
 assert.equal(await verifyTurnstile(testEnv,'event_inquiry',token,mock(d)),true);
 for(const data of [{...d,hostname:'lodge.example.org'},{...d,action:'event_inquiry'},{success:false,'error-codes':['invalid-input-response']},{success:false,'error-codes':['timeout-or-duplicate']}])assert.equal(await verifyTurnstile(testEnv,'event_inquiry',token,mock(data)),false);
 assert.equal(await verifyTurnstile(testEnv,'tour_booking','not-dummy',fail),false);
 assert.equal(await verifyTurnstile(live,'cabin_checkout',token,fail),false);
});
test('live verification binds action, hostname, 300-second freshness, one use, exact success; rejects outages',async()=>{
 let calls=0;
 const request=async(url,options)=>{assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');assert.deepEqual(JSON.parse(options.body),{secret:live.HORSEHEAD_TURNSTILE_SECRET_KEY,response:'synthetic-token'});calls++;return Response.json(calls===1?result:{success:false,'error-codes':['timeout-or-duplicate']});};
 assert.equal(await verifyTurnstile(live,'cabin_checkout','synthetic-token',request,now),true);
 assert.equal(await verifyTurnstile(live,'cabin_checkout','synthetic-token',request,now),false);assert.equal(calls,2);
 for(const data of [{...result,hostname:'attacker.example.org'},{...result,action:'cabin_quote'},{...result,challenge_ts:new Date(now-300001).toISOString()},{...result,challenge_ts:new Date(now+6000).toISOString()},{...result,challenge_ts:'invalid'},{...result,success:'true'},{...result,'error-codes':['timeout-or-duplicate']}])assert.equal(await verifyTurnstile(live,'cabin_checkout','synthetic-token',mock(data),now),false);
 for(const token of [null,'','x'.repeat(2049),'a b'])assert.equal(await verifyTurnstile(live,'cabin_checkout',token,fail),false);
 assert.equal(await verifyTurnstile(live,'cabin_checkout','synthetic-token',fail,now),false);
 assert.equal(await verifyTurnstile(live,'cabin_checkout','synthetic-token',async()=>new Response('oops',{status:502}),now),false);
});
test('all native public mutation entry points verify before claiming or inventory writes',()=>{
 for(const [path,action,mutation] of [['src/app/event-inquiry/actions.ts','event_inquiry','await claimSubmission'],['src/app/tour-booking/actions.ts','tour_booking','await claimSubmission'],['src/lib/pms/native-cabin-server.ts','cabin_checkout','native_cabin_start('],['src/lib/pms/native-cabin-server.ts','cabin_quote','native_cabin_quote(']]){
 const s=fs.readFileSync(path,'utf8'),check=s.indexOf("verifyTurnstile(process.env,'"+action+"'");
 assert.ok(check>=0&&s.indexOf(mutation)>check,path);
 }
});
