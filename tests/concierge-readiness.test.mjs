import {test} from 'node:test';import assert from 'node:assert/strict';
import {readinessAllowed,runReadinessProbe} from '../src/lib/venue/concierge-readiness-policy.mjs';
const env={VERCEL_ENV:'production',HHL_STAFF_DESK:'true',HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS:'false',NEXT_PUBLIC_SITE_LIVE:'false',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false',HORSEHEAD_SEND_MODE:'shadow',HORSEHEAD_SMS_MODE:'shadow',HORSEHEAD_OPENAI_MODEL:'test-model'};
test('every mode gate fails closed before claiming or contacting the provider',async()=>{
 for(const key of Object.keys(env).filter(k=>k!=='HORSEHEAD_OPENAI_MODEL')){
  let called=false;const config={...env,[key]:undefined};assert.equal(readinessAllowed(config),false);
  assert.equal(await runReadinessProbe({env:config,claim:async()=>{called=true;return true}}),'disabled_or_already_checked');assert.equal(called,false);
 }
});
test('claims once before exact-model read and fixed synthetic classifier, records only status',async()=>{
 let claimed=false;const order=[];
 const context={env,claim:async()=>{order.push('claim');if(claimed)return false;claimed=true;return true},read:async model=>{order.push(model);return 'authenticated_model_listed'},synthetic:async()=>{order.push('synthetic');return {modelUsed:true}},record:async status=>order.push(status)};
 assert.equal(await runReadinessProbe(context),'synthetic_classifier_verified');assert.equal(await runReadinessProbe(context),'disabled_or_already_checked');assert.deepEqual(order,['claim','test-model','synthetic','synthetic_classifier_verified','claim']);
});
test('unverified model never invokes synthetic inference; provider exception is redacted',async()=>{
 for(const read of [async()=> 'authenticated_model_not_listed',async()=>{throw new Error('provider credential');}]){
  let result,called=false;await runReadinessProbe({env,claim:async()=>true,read,synthetic:async()=>{called=true;return {modelUsed:true}},record:async status=>result=status});
  assert.equal(called,false);assert.ok(['authenticated_model_not_listed','unavailable'].includes(result));
 }
});
test('synthetic fallback is a review result, never a success',async()=>{
 assert.equal(await runReadinessProbe({env,claim:async()=>true,read:async()=> 'authenticated_model_listed',synthetic:async()=>({modelUsed:false}),record:async()=>{}}),'synthetic_classifier_review');
});
