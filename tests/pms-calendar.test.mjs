import {test} from 'node:test';
import assert from 'node:assert/strict';
import {span,validDay,validBlock,step} from '../src/lib/pms/calendar.mjs';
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
