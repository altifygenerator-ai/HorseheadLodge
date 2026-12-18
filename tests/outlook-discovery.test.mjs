import assert from 'node:assert/strict';
import {test} from 'node:test';
import {GraphError, discoverOutlookMetadata, outlookDiscoveryEnabled} from '../src/lib/venue/graph.ts';
import {identifyMail} from '../src/lib/venue/intake.ts';
const env={
 VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feature/horsehead-staging-integration',
 HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS:'false',NEXT_PUBLIC_SITE_LIVE:'false',
 NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false',HORSEHEAD_SEND_MODE:'shadow',
 HORSEHEAD_GRAPH_MAILBOX:'contact@horseheadlakelodge.com',
 HORSEHEAD_GRAPH_TENANT_ID:'bd4a9c8b-6d3f-4fd7-ae85-6ab54fed4cda',
 HORSEHEAD_GRAPH_CLIENT_ID:'2c5f7215-d79c-4c86-abfb-e8aac43333d5',
 HORSEHEAD_GRAPH_CLIENT_SECRET:'local-fixture-not-a-secret',
};
test('discovery fails closed outside the authorized preview',async()=>{
 assert.equal(outlookDiscoveryEnabled(env),true);
 for(const change of [{VERCEL_ENV:'production'},{HORSEHEAD_SEND_MODE:'live'},{HORSEHEAD_GRAPH_MAILBOX:'scott@horseheadlakelodge.com'},{HORSEHEAD_GRAPH_CLIENT_SECRET:''}]){
  let called=false;
  await assert.rejects(discoverOutlookMetadata(async()=>{called=true;}, {...env,...change}),/disabled/);
  assert.equal(called,false);
 }
});
test('lists nested folders and calendars; no messages or events; denied controls verified',async()=>{
 const urls=[];
 const read=async url=>{
  urls.push(url);
  const u=new URL(url); const path=decodeURIComponent(u.pathname);
  if(path.includes('scott@')){assert.equal(u.searchParams.get('$select'),'id');throw new GraphError(403);}
  if(path.endsWith('childFolders'))return {value:[{id:'child',displayName:'Wedding leads',childFolderCount:0}]};
  if(path.endsWith('mailFolders')){
   if(u.searchParams.has('$skiptoken'))return {value:[{id:'archive',displayName:'Archive',childFolderCount:0}]};
   return {value:[{id:'inbox',displayName:'Inbox',childFolderCount:1}],'@odata.nextLink':u.origin+u.pathname+'?$skiptoken=next'};
  }
  if(path.endsWith('calendars'))return {value:[{id:'cal',name:'Venue',isDefaultCalendar:true}]};
  throw Error('unexpected request');
 };
 const r=await discoverOutlookMetadata(read,env);
 assert.equal(r.mail.status,'verified_read_only');
 assert.equal(r.calendars.status,'verified_read_only');
 assert.equal(r.mailOutside,'access_denied');
 assert.equal(r.calendarOutside,'access_denied');
 assert.deepEqual(r.mail.entries.map(f=>f.path),['Inbox','Archive','Inbox / Wedding leads']);
 assert.equal(r.calendars.entries[0].isDefault,true);
 assert.ok(urls.every(url=>!new URL(url).pathname.match(/\/messages|\/events/)));
});
test('unexpected personal mailbox access is flagged without retaining response',async()=>{
 const r=await discoverOutlookMetadata(async()=>({value:[{id:'opaque',displayName:'Folder',name:'Calendar'}]}),env);
 assert.equal(r.mailOutside,'unexpected_access');assert.equal(r.calendarOutside,'unexpected_access');
});
test('404 and token failure do not prove scope restrictions',async()=>{
 const r=await discoverOutlookMetadata(async url=>{
  if(url.includes('scott'))throw new GraphError(404);
  if(url.includes('/calendars'))throw new GraphError(401);
  return {value:[]};
 },env);
 assert.equal(r.mailOutside,'graph_http_404'); assert.equal(r.calendarOutside,'not_tested');
 assert.equal(r.calendars.status,'graph_http_401');
});
test('malicious or cross-mailbox continuation is not followed',async()=>{
 let wrong=false;
 const r=await discoverOutlookMetadata(async url=>{
  if(url.includes('example.com'))wrong=true;
  if(url.includes('scott'))throw new GraphError(403);
  if(url.includes('/mailFolders'))return {value:[],'@odata.nextLink':'https://example.com/private'};
  return {value:[]};
 },env);
 assert.equal(wrong,false);assert.equal(r.mail.status,'read_unavailable');assert.equal(r.mailOutside,'not_tested');
});
test('Zola notifications remain marketplace staff review even with an allowlisted reply address',()=>{
 const item={id:'fixture',receivedDateTime:'2026-12-17T00:00:00Z',from:{emailAddress:{address:'relay@example.test'}},replyTo:[{emailAddress:{address:'guest@example.test'}}],subject:'Wedding inquiry'};
 assert.deepEqual(identifyMail(item,{HORSEHEAD_ZOLA_SENDERS:'relay@example.test'}),{source:'zola',email:'',name:''});
 assert.equal(identifyMail(item,{HORSEHEAD_WEDDINGWIRE_SENDERS:'relay@example.test'}).email,'guest@example.test');
});

test('unverified marketplace domains go to review instead of generic auto-reply',()=>{
 const item={id:'fixture',receivedDateTime:'2026-12-17T00:00:00Z',from:{emailAddress:{address:'alerts@notifications.eventective.com'}},subject:'Event inquiry'};
 assert.deepEqual(identifyMail(item,{}),{source:'eventective',email:'',name:''});
 assert.deepEqual(identifyMail({...item,from:{emailAddress:{address:'alerts@weddingpro.com'}}},{}),{source:'outlook',email:'',name:''});
 assert.equal(identifyMail({...item,from:{emailAddress:{address:'guest@notzola.com'}}},{}).email,'guest@notzola.com');
});
