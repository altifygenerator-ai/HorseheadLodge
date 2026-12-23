import {test} from 'node:test';
import assert from 'node:assert/strict';
import {span,validDay,validBlock,step,pinnedCalendarReadAllowed} from '../src/lib/pms/calendar.mjs';
test('calendar spans include leap days and cross year boundaries',()=>{
 assert.equal(span('2028-02-12','month').days.length,29);
 assert.equal(span('2026-12-30','week').end,'2027-01-03');
 assert.equal(span('2026-12-30','month').end,'2027-01-01');
 assert.equal(step('2026-03-08',1),'2026-03-09');
 assert.equal(step('2026-11-01',1),'2026-11-02');
});
test('rehearsals reject empty, repeated, excessive and invalid inputs',()=>{
 assert.equal(validDay('2026-02-29'),false);
 assert.ok(validBlock('2026-12-01','2027-01-01',['main-lodge','event-venue']));
 for(const ids of [[],['a','a'],['bad id']])assert.equal(validBlock('2026-12-01','2026-12-02',ids),false);
 for(const end of ['2026-12-01','2027-01-02','2026-12-32'])assert.equal(validBlock('2026-12-01',end,['main-lodge']),false);
});

test('calendar pull is read-only and explicitly gated to the isolated production desk or approved preview',()=>{
 const prod={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',HHL_STAFF_DESK:'true',HORSEHEAD_SEND_MODE:'shadow',HORSEHEAD_SMS_MODE:'shadow',NEXT_PUBLIC_SITE_LIVE:'false',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false',HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS:'false',DATABASE_URL:'fixture',HORSEHEAD_STAFF_SECRET:'x'.repeat(32)};
 assert.equal(pinnedCalendarReadAllowed(prod),true);
 for(const key of Object.keys(prod)){const changed={...prod,[key]:undefined};assert.equal(pinnedCalendarReadAllowed(changed),false,key);}
 assert.equal(pinnedCalendarReadAllowed({...prod,NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'true'}),false);
 assert.equal(pinnedCalendarReadAllowed({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feature/horsehead-staging-integration'}),true);
 assert.equal(pinnedCalendarReadAllowed({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'unrelated'}),false);
});
