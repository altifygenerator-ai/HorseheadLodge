import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {verifiedPublicReceipt} from '../src/lib/venue/public-receipt.mjs';
const receipt='00000000-0000-4000-8000-000000000001';
test('Only exact success flag and a single valid UUID may trigger a lookup',async()=>{
 let calls=0;const lookup=async()=>{calls++;return true;};
 for(const [flag,value] of [[undefined,receipt],['0',receipt],['yes',receipt],[true,receipt],[['1','1'],receipt],['1',null],['1',''],['1','forged'],['1',[receipt]],['1',receipt+' extra']])assert.equal(await verifiedPublicReceipt(flag,value,lookup),null);
 assert.equal(calls,0);
});
test('A persisted positive lookup is the only success; missing or unavailable fails closed',async()=>{
 assert.equal(await verifiedPublicReceipt('1',receipt,async id=>{assert.equal(id,receipt);return true;}),receipt);
 assert.equal(await verifiedPublicReceipt('1',receipt,async()=>false),null);
 assert.equal(await verifiedPublicReceipt('1',receipt,async()=>[]),null);
 assert.equal(await verifiedPublicReceipt('1',receipt,async()=>1),null);
 assert.equal(await verifiedPublicReceipt('1',receipt,async()=>{throw Error('DB unavailable')}),null);
});
test('Both public routes confirm real rows independently of GA4 and do not promise automated email',()=>{
 for(const [file,source,requested] of [['src/app/tour-booking/page.tsx',"source='direct'",'scheduled'],['src/app/event-inquiry/page.tsx',"source='website'",'sent']]){
  const p=fs.readFileSync(file,'utf8');
  assert.ok(p.includes('const receipt = await verifiedPublicReceipt(query.'+requested+', query.receipt'));
  assert.ok(p.includes(source));assert.ok(p.includes('receipt !== null && process.env.NEXT_PUBLIC_HORSEHEAD_GA4_ENABLED'));
  assert.match(p,/{receipt \? <p role="status">/);assert.match(p,/attempted \?\s*<><p role="alert">We could not verify/);
  assert.doesNotMatch(p,/query\.(?:scheduled|sent) \? <p role="status">|Look for a (?:confirmation|reply)/);
  assert.match(p,/referrer: 'no-referrer'/);
 }
 const tour=fs.readFileSync('src/app/tour-booking/page.tsx','utf8');
 assert.match(tour,/status in \('scheduled','confirmed'\) and ends_at > now\(\)/);
});
