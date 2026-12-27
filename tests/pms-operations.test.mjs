import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canSuggestConciergeReply,weddingInquiriesHref} from '../src/lib/venue/staff-console-policy.mjs';
import {canAccess,calendarExportDecision,sourceIdentity,classifyMigrationRow,summarizeOperations} from '../src/lib/pms/operations.mjs';
const dest={provider:'hostaway',accountId:'test',listingId:'3',resourceId:'cabin3',enabled:true};
const ext={id:'event-1',resourceId:'cabin3',start:'2026-12-13',end:'2026-12-17',state:'external',source:'external',originVerified:true,origin:dest,originEventId:'original'};
test('same-origin calendar echo suppressed even with forwarding enabled',()=>assert.equal(calendarExportDecision(ext,{...dest,forwardExternal:true}).reason,'origin_echo'));
test('other provider forwarding requires approval',()=>assert.equal(calendarExportDecision(ext,{...dest,provider:'other'}).reason,'forwarding_not_approved'));
test('approved external forwarding preserves stable UID',()=>assert.equal(calendarExportDecision(ext,{...dest,provider:'other',forwardExternal:true}).uid,'event-1@pms-calendar'));
test('unknown external origin is not published',()=>assert.equal(calendarExportDecision({...ext,originVerified:false},dest).reason,'unknown_origin'));
test('local confirmed reservation is exported',()=>assert.equal(calendarExportDecision({...ext,state:'confirmed',source:'local'},dest).export,true));
test('cancelled event is removed from export',()=>assert.equal(calendarExportDecision({...ext,state:'cancelled'},dest).export,false));
test('different cabin cannot be exported to wrong listing',()=>assert.equal(calendarExportDecision({...ext,resourceId:'cabin2'},dest).export,false));
test('inactive staff denied even if owner',()=>assert.equal(canAccess({active:false,role:'owner'},'finance.write'),false));
test('staff cannot manage money by default',()=>assert.equal(canAccess({active:true,role:'staff'},'finance.read'),false));
test('technical access not automatically financial',()=>assert.equal(canAccess({active:true,role:'technical'},'finance.read'),false));
test('trusted explicit grants and deny override',()=>{assert.equal(canAccess({active:true,role:'staff',granted:['messages.send']},'messages.send'),true);assert.equal(canAccess({active:true,role:'owner',denied:['finance.write']},'finance.write'),false)});
test('unknown role or capability denied',()=>{assert.equal(canAccess({active:true,role:'anything',granted:['finance.read']},'finance.read'),false);assert.equal(canAccess({active:true,role:'owner'},'unknown'),false)});
const r={provider:'source',accountId:'one',externalId:'abc',fingerprint:'hash1'};
test('migration replay unchanged and changes staged',()=>{assert.equal(classifyMigrationRow(r,[r]),'unchanged');assert.equal(classifyMigrationRow({...r,fingerprint:'hash2'},[r]),'stage_update')});
test('no stable id remains review only',()=>assert.equal(classifyMigrationRow({...r,externalId:null},[]),'review'));
test('same external id different accounts distinct',()=>assert.notEqual(sourceIdentity(r),sourceIdentity({...r,accountId:'two'})));
test('conflicting migration index requires review',()=>assert.equal(classifyMigrationRow(r,[r,r]),'review'));
const wedding={id:'w',kind:'wedding',state:'confirmed',financial:{canonicalKey:'invoice',verified:true,currency:'USD',totalCents:100000,netCollectedCents:25000}};
test('reports exclude holds and external blocks from revenue and count wedding once',()=>{const x=summarizeOperations([wedding,{id:'e',kind:'external',state:'confirmed',financial:wedding.financial},{id:'h',kind:'cabin',state:'held'}]);assert.equal(x.confirmedWeddings,1);assert.equal(x.externalBlocks,1);assert.equal(x.holds,1);assert.equal(x.verifiedOutstandingCents,75000);assert.equal(x.verifiedCollectedCents,25000)});
test('unknown balance is not treated as paid or zero due',()=>assert.equal(summarizeOperations([{id:'x',kind:'cabin',state:'confirmed'}]).unverifiedFinancialRecords,1));
test('duplicate reservation or invoice fails rather than doubling revenue',()=>{assert.throws(()=>summarizeOperations([wedding,wedding]));assert.throws(()=>summarizeOperations([wedding,{...wedding,id:'other'}]))});
test('verified overpayment shown separately',()=>assert.equal(summarizeOperations([{...wedding,financial:{...wedding.financial,netCollectedCents:110000}}]).verifiedCreditCents,10000));


test('shared staff cannot invoke the concierge reply action, management can',()=>{
 const named={email:'fixture@example.test'};
 for(const role of ['staff','technical','unknown',undefined])assert.equal(canSuggestConciergeReply({...named,role}),false);
 for(const role of ['owner','manager'])assert.equal(canSuggestConciergeReply({...named,role}),true);
 assert.equal(canSuggestConciergeReply(null),false);
 assert.equal(canSuggestConciergeReply({email:'bootstrap',role:'owner'}),false);
 const desk=readFileSync(new URL('../src/app/operations/LodgeDesk.tsx',import.meta.url),'utf8');
 const suggest=desk.slice(desk.indexOf('async function suggest('),desk.indexOf('import Reports'));
 assert.match(suggest, /if\(!canSuggestConciergeReply\(staff\)/);
 assert.ok(suggest.indexOf('if(!canSuggestConciergeReply(staff)')<suggest.indexOf('const sql=database()'),'Authorize before reading customer correspondence or invoking AI');
});

test('staff inquiry navigation points at the guest record section, not restricted team tools',()=>{
 assert.equal(weddingInquiriesHref('staff'),'/operations?tab=events#couples');
 for(const role of ['owner','manager'])assert.equal(weddingInquiriesHref(role),'/operations/team#weddings');
 const page=readFileSync(new URL('../src/app/operations/page.tsx',import.meta.url),'utf8');
 const desk=readFileSync(new URL('../src/app/operations/LodgeDesk.tsx',import.meta.url),'utf8');
 assert.equal(page.match(/href=\{weddingInquiriesHref\(staff.role\)\}/g)?.length,2);
 assert.match(desk, /href=\{weddingInquiriesHref\(staff.role\)\}/);
 assert.match(desk, /<h2 id="couples">Couples &amp; inquiries<\/h2>/);
});
