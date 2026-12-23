import {test} from 'node:test';
import assert from 'node:assert/strict';
import {span,validDay,validBlock,step,pinnedCalendarReadAllowed,channelSourceEditAllowed,transitionOverlay} from '../src/lib/pms/calendar.mjs';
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

import {validFeed,parseCalendar,transitionProvider} from '../src/lib/pms/feed.ts';
test('Hostaway temporary inbound feed accepts only the pinned provider host and full-day events',()=>{
 assert.equal(transitionProvider,'Hostaway');
 assert.equal(validFeed('Hostaway','https://ical.hostaway.com/ical/fixture.ics').hostname,'ical.hostaway.com');
 for(const u of ['http://ical.hostaway.com/ical/fixture.ics','https://ical.hostaway.com.example/ical/fixture.ics','https://ical.hostaway.com:444/ical/fixture.ics','https://ical.hostaway.com/ical/fixture.ics#x','https://user@ical.hostaway.com/ical/fixture.ics'])assert.throws(()=>validFeed('Hostaway',u));
 assert.throws(()=>validFeed('Find A Place','https://ical.hostaway.com/ical/fixture.ics'));
 const raw='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:fixture-source-1\r\nDTSTART;VALUE=DATE:20270318\r\nDTEND;VALUE=DATE:20270322\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
 assert.deepEqual(parseCalendar(raw).map(({start,end})=>({start,end})),[{start:'2027-03-18',end:'2027-03-22'}]);
 assert.throws(()=>parseCalendar(raw.replace('DTEND;VALUE=DATE:20270322','DTEND;VALUE=DATE:20270318')));
});

test('same-source Hostaway overlap displays only additional blocked nights and never releases old blocks',()=>{
 const source=[{resource_id:'main-lodge',first_day:'2027-03-18',last_day:'2027-03-22'},{resource_id:'main-lodge',first_day:'2027-03-19',last_day:'2027-03-23'}];
 const prior=[{resource_id:'main-lodge',first_day:'2027-03-18',last_day:'2027-03-19'},{resource_id:'main-lodge',first_day:'2027-03-21',last_day:'2027-03-22'}];
 assert.deepEqual(transitionOverlay(source,prior,'2027-03-17','2027-03-25'),[
  {resource_id:'main-lodge',first_day:'2027-03-19',last_day:'2027-03-21',status:'Hostaway'},
  {resource_id:'main-lodge',first_day:'2027-03-22',last_day:'2027-03-23',status:'Hostaway'}]);
 assert.deepEqual(transitionOverlay([],prior,'2027-03-17','2027-03-25'),[]);assert.equal(prior.length,2);
});

test('only owner route may accept Airbnb and Vrbo source URLs in isolated production; no implicit Hostaway or Find A Place change',()=>{
 const safe={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',HHL_STAFF_DESK:'true',HORSEHEAD_SEND_MODE:'shadow',HORSEHEAD_SMS_MODE:'shadow',NEXT_PUBLIC_SITE_LIVE:'false',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false',HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS:'false',DATABASE_URL:'fixture',HORSEHEAD_STAFF_SECRET:'x'.repeat(32)};
 for(const p of ['Airbnb','Vrbo'])assert.equal(channelSourceEditAllowed(p,safe),true);
 for(const p of ['Hostaway','Find A Place','Google','unknown','airbnb',''])assert.equal(channelSourceEditAllowed(p,safe),false);
 for(const k of Object.keys(safe))assert.equal(channelSourceEditAllowed('Airbnb',{...safe,[k]:undefined}),false,k);
 assert.equal(channelSourceEditAllowed('Airbnb',{...safe,NEXT_PUBLIC_SITE_LIVE:'true'}),false);
 const preview={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feature/horsehead-staging-integration'};
 assert.equal(channelSourceEditAllowed('Find A Place',preview),true);
 assert.equal(channelSourceEditAllowed('Hostaway',preview),false);
});
test('direct calendar source rejects wrong-provider and non-HTTPS addresses',()=>{
 for(const [p,u] of [['Airbnb','https://www.airbnb.com/calendar/ical/123.ics?s=fixture'],['Vrbo','https://www.vrbo.com/icalendar/fixture.ics']])assert.ok(validFeed(p,u));
 for(const [p,u] of [['Airbnb','https://www.vrbo.com/icalendar/fixture.ics'],['Vrbo','https://www.airbnb.com/calendar/ical/123.ics'],['Airbnb','https://www.airbnb.com.evil.example/calendar.ics'],['Vrbo','http://www.vrbo.com/icalendar/fixture.ics']])assert.throws(()=>validFeed(p,u));
});
