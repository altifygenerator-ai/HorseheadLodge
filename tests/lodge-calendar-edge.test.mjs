import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const file=fs.readFileSync(new URL('../supabase/functions/lodge-calendar/index.js',import.meta.url),'utf8');
const fixtureToken='12345678-1234-1234-1234-1234567890ab';
const url='https://example.invalid/lodge-calendar/'+fixtureToken+'.ics';
function fixture(provider,fail=false) {
 let handler,calls=[];
 const sql=async(parts,...params)=>{
  calls.push({query:parts.join('?'),params});
  if(fail)throw Error('fixture failure');
  return calls.length===1?(provider?[{resource_id:'fixture-cabin',provider}]:[]):
    [{uid:'synthetic-hash',first:'20310903',last:'20310904'}];
 };
 vm.runInNewContext(file.replace(/^import postgres[^\n]+\n/,''),{
  postgres:()=>sql,Deno:{env:{get:()=> 'fixture'},serve:fn=>{handler=fn}},URL,Request,Response,Date,
 });
 return {handler,calls};
}
test('temporary Hostaway source has no outbound calendar, even with a valid token',async()=>{
 const f=fixture('Hostaway');assert.equal((await f.handler(new Request(url))).status,404);assert.equal(f.calls.length,1);
});
test('valid direct provider returns private generic dated event only, excludes own source',async()=>{
 const f=fixture('Find A Place');const r=await f.handler(new Request(url));
 assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/private, no-store/);
 const ics=await r.text();assert.match(ics,/DTSTART;VALUE=DATE:20310903\r\nDTEND;VALUE=DATE:20310904/);
 assert.match(ics,/SUMMARY:Unavailable/);assert.equal(ics.includes(fixtureToken),false);assert.doesNotMatch(ics,/guest|email|phone/i);
 assert.equal(f.calls.length,2);assert.match(f.calls[1].query,/provider<>/);assert.equal(f.calls[1].params.filter(v=>v==='Find A Place').length,2);
});
test('HEAD, malformed token, unrecognized token and DB error retain safe behavior',async()=>{
 const f=fixture('Vrbo');const head=await f.handler(new Request(url,{method:'HEAD'}));assert.equal(head.status,200);assert.equal(await head.text(),'');
 const bad=fixture('Airbnb');assert.equal((await bad.handler(new Request('https://example.invalid/lodge-calendar/nonsense.ics'))).status,404);assert.equal(bad.calls.length,0);
 assert.equal((await fixture(null).handler(new Request(url))).status,404);
 assert.equal((await fixture('Airbnb',true).handler(new Request(url))).status,503);
});
