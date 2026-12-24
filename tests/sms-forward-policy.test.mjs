import {test} from 'node:test';
import assert from 'node:assert/strict';
import {staffForwardConfig} from '../src/lib/venue/sms-forward-policy.mjs';
const now=Date.parse('2030-01-20T12:00:00Z');
const live={VERCEL_ENV:'production',HORSEHEAD_SEND_MODE:'live',HORSEHEAD_SMS_MODE:'live',HORSEHEAD_SMS_FORWARD_MODE:'live',HORSEHEAD_SMS_FORWARD_VERIFIED:'true',HORSEHEAD_SMS_FORWARD_CONSENTED:'true',HORSEHEAD_SMS_FORWARD_SCOTT_PHONE:'+15005550006',HORSEHEAD_SMS_FORWARD_ACTIVATED_AT:'2030-01-20T11:00:00Z',HORSEHEAD_SMS_FORWARD_DESK_ORIGIN:'https://staff.example.test'};
test('forward to a verified, consented staff number only with explicit production/live configuration',()=>{
 assert.equal(staffForwardConfig({},now),null);
 for(const key of Object.keys(live))assert.equal(staffForwardConfig({...live,[key]:undefined},now),null,key);
 for(const key of ['HORSEHEAD_SMS_MODE','HORSEHEAD_SEND_MODE','HORSEHEAD_SMS_FORWARD_MODE'])assert.equal(staffForwardConfig({...live,[key]:'shadow'},now),null,key);
 assert.equal(staffForwardConfig({...live,VERCEL_ENV:'preview'},now),null);
 assert.equal(staffForwardConfig({...live,HORSEHEAD_SMS_FORWARD_ACTIVATED_AT:'2030-01-21'},now),null);
 const config=staffForwardConfig(live,now);
 assert.equal(config.to,'+15005550006');assert.equal(config.activatedAt.toISOString(),'2030-01-20T11:00:00.000Z');
 assert.match(config.body,/https:\/\/staff\.example\.test\/operations\/sms-handoff/);
 assert.doesNotMatch(config.body,/15005550006|\bfixture\b/);
});
