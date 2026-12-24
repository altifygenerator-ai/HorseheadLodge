import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coexistenceAllowed,coexistenceRequested,isolatedProductionDesk,productionDeskAllowed,smsConsentAllowed} from '../src/lib/venue/public-shadow-policy.mjs';
import {pinnedCalendarReadAllowed,channelSourceEditAllowed} from '../src/lib/pms/calendar.mjs';
import {staffForwardConfig} from '../src/lib/venue/sms-forward-policy.mjs';
const isolated={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',HHL_STAFF_DESK:'true',HORSEHEAD_SEND_MODE:'shadow',HORSEHEAD_SMS_MODE:'shadow',HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS:'false',NEXT_PUBLIC_SITE_LIVE:'false',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false',DATABASE_URL:'fixture',HORSEHEAD_STAFF_SECRET:'x'.repeat(32)};
const coexist={...isolated,HHL_PUBLIC_SHADOW_COEXISTENCE:'true',NEXT_PUBLIC_SITE_LIVE:'true',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'true'};
test('only explicit production main public shadow can share staff and pinned pulls',()=>{
 assert.equal(productionDeskAllowed(isolated),true);
 assert.equal(channelSourceEditAllowed('Airbnb',isolated),true);
 assert.equal(productionDeskAllowed({...coexist,HHL_PUBLIC_SHADOW_COEXISTENCE:undefined}),false);
 assert.equal(pinnedCalendarReadAllowed({...coexist,HHL_PUBLIC_SHADOW_COEXISTENCE:undefined}),false);
 for(const env of [coexist,{...coexist,NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false'},{...coexist,NEXT_PUBLIC_SITE_LIVE:'false',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false'}]){
  assert.equal(coexistenceAllowed(env),true);assert.equal(productionDeskAllowed(env),true);
  assert.equal(pinnedCalendarReadAllowed(env),true);assert.equal(isolatedProductionDesk(env),false);
  for(const provider of ['Airbnb','Vrbo','Find A Place','Hostaway'])assert.equal(channelSourceEditAllowed(provider,env),false);
 }
 for(const key of Object.keys(coexist)){
  if(key==='HHL_PUBLIC_SHADOW_COEXISTENCE')continue;
  const missing={...coexist,[key]:undefined};assert.equal(coexistenceAllowed(missing),false,key);
  assert.equal(productionDeskAllowed(missing),false,key);assert.equal(pinnedCalendarReadAllowed(missing),false,key);
 }
 for(const [key,value] of [['VERCEL_ENV','preview'],['VERCEL_GIT_COMMIT_REF','feature/horsehead-staging-integration'],['HORSEHEAD_STAFF_SECRET','short'],['HORSEHEAD_SEND_MODE','live'],['HORSEHEAD_SMS_MODE','live'],['HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS','true'],['NEXT_PUBLIC_SITE_LIVE','false']]){
  const invalid={...coexist,[key]:value};assert.equal(coexistenceAllowed(invalid),false,key);assert.equal(productionDeskAllowed(invalid),false,key);assert.equal(pinnedCalendarReadAllowed(invalid),false,key);
 }
});
test('consent and staff forwarding cannot run even on conflicting delivery flags',()=>{
 assert.equal(smsConsentAllowed({...coexist,HORSEHEAD_SMS_CONSENT_FORM_ENABLED:'true'}),false);
 assert.equal(smsConsentAllowed({HORSEHEAD_SMS_CONSENT_FORM_ENABLED:'true'}),true);
 assert.equal(coexistenceRequested({...coexist,HORSEHEAD_SEND_MODE:'live'}),true);
 assert.equal(staffForwardConfig({...coexist,HORSEHEAD_SEND_MODE:'live',HORSEHEAD_SMS_MODE:'live',HORSEHEAD_SMS_FORWARD_MODE:'live',HORSEHEAD_SMS_FORWARD_VERIFIED:'true',HORSEHEAD_SMS_FORWARD_CONSENTED:'true',HORSEHEAD_SMS_FORWARD_SCOTT_PHONE:'+12025550101',HORSEHEAD_SMS_FORWARD_ACTIVATED_AT:'2020-01-01',HORSEHEAD_SMS_FORWARD_DESK_ORIGIN:'https://example.test'}),null);
});
