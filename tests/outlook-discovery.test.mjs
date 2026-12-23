import assert from 'node:assert/strict';
import {test} from 'node:test';
import {GraphError, discoverOutlookMetadata, outlookDiscoveryEnabled, outlookDiscoveryBlockers, resolveApprovedLeadFolders, probeOutlookLeadSources, approvedPreviewSelection, parsePreviewSelection, outlookScopeDiagnostic} from '../src/lib/venue/graph.ts';
import {identifyMail,identifyFolderMail} from '../src/lib/venue/intake.ts';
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

const scoped={...env,HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID:'wp',HORSEHEAD_GRAPH_CALENDAR_ID:'cal'};
const fixtureMetadata=()=>({
 mail:{status:'verified_read_only',truncated:false,entries:[
  {path:'Inbox',id:'root'},{path:'Inbox / Eventective',id:'ev'},
  {path:'Inbox / WebSite Leads',id:'web'},{path:'Inbox / Wedding Pro',id:'wp'},
  {path:'Deleted Items / Wedding Pro',id:'deleted'}]},
 calendars:{status:'verified_read_only',truncated:false,entries:[{id:'cal',path:'Calendar'}]},
 mailOutside:'access_denied',calendarOutside:'access_denied'
});
test('exact dedicated paths and pinned IDs required; no root inbox or ambiguous duplicate',()=>{
 const metadata=fixtureMetadata();
 assert.equal(resolveApprovedLeadFolders(metadata,scoped).ready,true);
 assert.deepEqual(resolveApprovedLeadFolders(metadata,scoped).folders.map(f=>f.id),['ev','web','wp']);
 assert.equal(resolveApprovedLeadFolders(metadata,{...scoped,HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID:'root'}).ready,false);
 assert.equal(resolveApprovedLeadFolders(metadata,{...scoped,HORSEHEAD_GRAPH_CALENDAR_ID:'typo'}).ready,false);
 metadata.mail.entries.push({path:'Inbox / Wedding Pro',id:'wp2'});
 assert.equal(resolveApprovedLeadFolders(metadata,scoped).ready,false);
 assert.equal(resolveApprovedLeadFolders({...fixtureMetadata(),mailOutside:'unexpected_access'},scoped).ready,false);
});
test('folder source hints never authorize replies and provider mismatch remains review',()=>{
 const msg={id:'sample',subject:'Hello',receivedDateTime:'2026-12-17T00:00:00Z',from:{emailAddress:{address:'unknown@example.test'}}};
 assert.deepEqual(identifyFolderMail(msg,'eventective',{}),{source:'eventective',email:'',name:''});
 assert.deepEqual(identifyFolderMail(msg,'website',{}),{source:'website',email:'',name:''});
 assert.deepEqual(identifyFolderMail(msg,'weddingpro',{}),{source:'outlook',email:'',name:''});
 const relay={...msg,from:{emailAddress:{address:'relay@example.test'}},replyTo:[{emailAddress:{address:'guest@example.test'}}]};
 const approved={HORSEHEAD_WEDDINGWIRE_SENDERS:'relay@example.test'};
 assert.equal(identifyFolderMail(relay,'weddingpro',approved).source,'weddingwire');
 assert.equal(identifyFolderMail(relay,'weddingpro',approved).email,'guest@example.test');
 assert.equal(identifyFolderMail(relay,'eventective',approved).email,'');
});
test('three bounded header samples and calendar view, aggregate only; a failed folder is isolated',async()=>{
 const calls=[];
 const read=async url=>{
  const u=new URL(url);calls.push(u);
  assert.ok(!u.searchParams.get('$select').includes('body'));
  if(u.pathname.endsWith('calendarView')){assert.equal(u.searchParams.get('$top'),'1');return {value:[]};}
  assert.equal(u.searchParams.get('$top'),'10');assert.match(u.pathname,/mailFolders\/(ev|web|wp)\/messages$/);
  if(u.pathname.includes('/web/'))throw new GraphError(429);
  return {value:[{id:'opaque',subject:'Private subject',from:{emailAddress:{address:'private@example.test'}},receivedDateTime:'2026-12-17T00:00:00Z'}, {id:'draft',isDraft:true}]};
 };
 const r=await probeOutlookLeadSources(fixtureMetadata(),(mail,key)=>identifyFolderMail(mail,key,{}),read,scoped);
 assert.equal(r.ready,false);assert.equal(r.calendarStatus,'verified_read_only');assert.equal(calls.length,4);
 assert.deepEqual(r.folders.map(f=>[f.key,f.status,f.review,f.ignored]),[
 ['eventective','verified_read_only',1,1],['website','graph_http_429',0,0],['weddingpro','verified_read_only',1,1]]);
 assert.ok(!JSON.stringify(r).includes('private@example.test')&&!JSON.stringify(r).includes('Private subject')&&!JSON.stringify(r).includes('opaque'));
});
test('no message or calendar-view request when isolated scope not established',async()=>{
 let calls=0;const r=await probeOutlookLeadSources({...fixtureMetadata(),calendarOutside:'unexpected_access'},()=>null,async()=>{calls++;},scoped);
 assert.equal(calls,0);assert.equal(r.ready,false);
});
test('all three folders and calendar can verify with empty samples',async()=>{
 const r=await probeOutlookLeadSources(fixtureMetadata(),()=>null,async()=>({value:[]}),scoped);
 assert.equal(r.ready,true);assert.equal(r.folders.length,3);
});

import {shadowStart,shadowStartValid} from '../src/lib/venue/outlook-shadow-state.ts';
test('explicit pause overrides old env; an owner start takes precedence',()=>{
 assert.equal(shadowStart('paused','2026-12-17T00:00:00Z'),undefined);
 assert.equal(shadowStart(undefined,'legacy-env'),'legacy-env');
 assert.equal(shadowStart('owner-start','legacy-env'),'owner-start');
 assert.equal(shadowStart(undefined,undefined),undefined);
 assert.equal(shadowStartValid('invalid'),false);
 assert.equal(shadowStartValid('9999-01-01T00:00:00Z'),false);
 assert.equal(shadowStartValid('2020-01-01T00:00:00Z'),true);
});

test('blocked discovery identifies fixed configuration keys, never their values',()=>{
 const result=outlookDiscoveryBlockers({...env,VERCEL_GIT_COMMIT_REF:'another-private-branch',HORSEHEAD_GRAPH_CLIENT_SECRET:'',HORSEHEAD_GRAPH_MAILBOX:'private@example.test'});
 assert.deepEqual(result,['VERCEL_GIT_COMMIT_REF','HORSEHEAD_GRAPH_MAILBOX','HORSEHEAD_GRAPH_CLIENT_SECRET']);
 assert.equal(outlookDiscoveryBlockers(env).length,0);
 assert.equal(JSON.stringify(result).includes('private@example.test'),false);
});

test('verified discovery pins the exact three IDs and unique default calendar rather than copied text',async()=>{
 const metadata=fixtureMetadata();
 metadata.calendars.entries[0].isDefault=true;
 const wrong={...scoped,HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID:'bad',HORSEHEAD_GRAPH_CALENDAR_ID:'bad'};
 const selected=approvedPreviewSelection(metadata,wrong);
 assert.deepEqual(selected,{folders:{eventective:'ev',website:'web',weddingpro:'wp'},calendarId:'cal'});
 const calls=[];
 const probe=await probeOutlookLeadSources(metadata,()=>null,async url=>{calls.push(url);return {value:[]};},wrong,selected);
 assert.equal(probe.ready,true);
 assert.ok(calls.some(url=>url.includes('/calendars/cal/calendarView')));
 metadata.mail.entries.find(x=>x.path==='Inbox / Eventective').id='changed';
 assert.equal(resolveApprovedLeadFolders(metadata,wrong,selected).ready,false);
 metadata.calendars.entries[0].isDefault=false;
 assert.equal(approvedPreviewSelection(metadata,wrong),null);
 assert.equal(resolveApprovedLeadFolders(metadata,wrong,selected).ready,false);
});
test('cannot derive a selection from ambiguous default, incomplete metadata or scope failure',()=>{
 const metadata=fixtureMetadata();metadata.calendars.entries[0].isDefault=true;
 metadata.calendars.entries.push({id:'another',path:'Calendar2',isDefault:true});
 assert.equal(approvedPreviewSelection(metadata,scoped),null);
 metadata.calendars.entries.pop();
 assert.equal(approvedPreviewSelection({...metadata,mailOutside:'unexpected_access'},scoped),null);
 assert.equal(approvedPreviewSelection({...metadata,mail:{...metadata.mail,truncated:true}},scoped),null);
 assert.equal(approvedPreviewSelection(metadata,{...scoped,VERCEL_ENV:'production'}),null);
 assert.equal(parsePreviewSelection({folders:{eventective:'a',website:'a',weddingpro:'b'},calendarId:'c'}),null);
});


test('scheduler scope diagnostics are specific, redacted and cannot authorize intake',()=>{
 const metadata=fixtureMetadata();
 metadata.mailOutside='unexpected_access';
 metadata.calendars.status='graph_http_401';
 const diagnostic=outlookScopeDiagnostic(metadata,null,scoped);
 assert.match(diagnostic,/mail_scope=unexpected_access/);
 assert.match(diagnostic,/calendar=graph_http_401/);
 assert.match(diagnostic,/ready=false/);
 metadata.mail.status='sensitive-token@example.test';
 assert.match(outlookScopeDiagnostic(metadata,null,scoped),/mail=unknown/);
 assert.ok(!outlookScopeDiagnostic(metadata,null,scoped).includes('sensitive-token'));
 assert.equal(resolveApprovedLeadFolders(metadata,scoped).ready,false);
});

// Synthetic, de-identified variants of recurrent archived inquiry themes.
// These test deterministic review/draft policy, not model training or delivery.
import {newestInquiry,reviewReason,draftCopy} from '../src/lib/venue/inquiry-guide.ts';
import {review as reviewShadow} from '../src/lib/venue/shadow-review.ts';
import {isAutomaticMail} from '../src/lib/venue/intake.ts';
import {renderLodgeMail,subjects} from '../src/lib/venue/lodge-mail.ts';
test('historical inquiry themes: date, guest count, pricing and exceptions stay in review',()=>{
 const seed=[{topic:'pricing',answer:'Approved starting price.'},{topic:'capacity',answer:'Approved capacity.'}];
 const reply=draftCopy('We are planning our wedding on 2027-06-05 for 120 guests.', ['availability','pricing','capacity'],seed,true);
 assert.match(reply,/confirm availability and pricing/);assert.doesNotMatch(reply,/Approved starting price/);assert.doesNotMatch(reply,/your preferred dates|an approximate guest count/);
 assert.match(reviewReason('Please cancel our contract and refund the deposit.'),/Personal review/);
 assert.match(reviewReason('We already booked another venue; do not contact us.'),/Do not follow up/);
 assert.equal(newestInquiry('Could we visit on Saturday?\nOn Fri, someone wrote:\nPrevious message about a refund.'),'Could we visit on Saturday?');
 for(const [subject,body,address,automatic,topics,decision] of [
 ['Wedding inquiry','Do you have dates?','fixture@example.test',false,['availability'],'Verify details with staff'],
 ['Wedding inquiry','Information only','',false,[],'Check sender in Outlook'],
 ['Wedding inquiry','Please remove me.','fixture@example.test',false,[],'Suppress contact'],
 ['Wedding inquiry','Tour information','fixture@example.test',true,['tours'],'Check sender in Outlook'],
 ['Re: Wedding inquiry','Can we pay?','fixture@example.test',false,['pricing'],'Staff follow-up']
 ]) {const r=reviewShadow(subject,body,address,1,automatic,topics);assert.equal(r.decision,decision);assert.equal(r.draft,null);}
});
test('all lodge mail templates render safe branded HTML and plain text without sending',()=>{
 for(const kind of Object.keys(subjects)){
  const r=renderLodgeMail(kind,'Fixture text <script>alert(1)</script> & details.');
  assert.match(r.subject,/Horsehead Lake Lodge/);assert.match(r.html,/Horsehead Lake Lodge/);assert.match(r.text,/Horsehead Lake Lodge/);
  assert.doesNotMatch(r.html,/<script>/i);assert.match(r.html,/&lt;script&gt;/);assert.doesNotMatch(r.html,/\{\{|\}\}/);
 }
 const guest=renderLodgeMail('inquiry','Thanks for reaching out.');assert.doesNotMatch(guest.html,/Set up staff login/);
 const invite=renderLodgeMail('invite','Fixture invitation.');assert.match(invite.html,/Set up staff login/);
 assert.throws(()=>renderLodgeMail('invoice','{{missing}}'));
});

test('provider notices and footer unsubscribe do not establish guest opt-out',()=>{
 const cases=[
  ['Wedding inquiry','Can we schedule a tour?\nUnsubscribe','fixture@example.test',true,'Review contact preferences'],
  ['Wedding inquiry','Venue inquiry\nUnsubscribe','',false,'Review contact preferences'],
  ['Wedding inquiry','Can we tour?\nOn Fri, a sender wrote:\nPlease remove me.','fixture@example.test',false,'Review contact preferences'],
  ['Wedding inquiry','Please remove me.','fixture@example.test',false,'Suppress contact'],
  ['Wedding inquiry','Please unsubscribe me.','fixture@example.test',true,'Review contact preferences'],
  ['unsubscribe','Please unsubscribe me.','fixture@example.test',false,'Suppress contact']
 ];
 for(const [subject,body,address,automatic,decision] of cases){
   const r=reviewShadow(subject,body,address,1,automatic,['tours']);
   assert.equal(r.decision,decision);assert.equal(r.draft,null);
 }
 assert.equal(isAutomaticMail({internetMessageHeaders:[{name:'Auto-Submitted',value:'no'},{name:'Precedence',value:'normal'}]}),false);
 assert.equal(isAutomaticMail({internetMessageHeaders:[{name:'Auto-Submitted',value:'auto-generated'}]}),true);
 assert.equal(isAutomaticMail({internetMessageHeaders:[{name:'Precedence',value:'bulk'}]}),true);
});
import {classifierVocabulary,draftGate} from '../src/lib/venue/concierge-policy.ts';
import {explicitOptOut,suspectOptOut} from '../src/lib/venue/inquiry-guide.ts';
import {createDraft,sendDraft,projectTour,removeTour} from '../src/lib/venue/graph.ts';
test('historical contact and tour themes distinguish stop by, opt-out and quoted footer',()=>{
 assert.equal(reviewReason('Can we stop by for a tour on Sunday at 10 am?'),'');
 assert.equal(suspectOptOut('May we stop by for a tour?'),false);
 assert.equal(explicitOptOut('Please stop contacting me.'),true);
 assert.match(reviewReason('To unsubscribe click here.'),/Review contact preferences/);
 const q='Our wedding is September 2027; 130 guests. Can we tour Sunday at 10 am, and confirm availability and price?';
 const d=draftCopy(q,['availability','pricing','tours'],[{topic:'pricing',answer:'Packages start at $9000.'}],true);
 assert.match(d,/check the calendar and confirm availability/);
 assert.match(d,/check the tour schedule/);
 assert.doesNotMatch(d,/\$9000|What time would work|guest count/);
});
test('concierge never receives free text or treats staff/provider provenance as authorship',()=>{
 const v=classifierVocabulary('Alice Smith alice@sample.invalid Olivia 555-555-0101 $1234 refZX Our wedding on 2027-04-20, how much for a tour?');
 assert.doesNotMatch(v,/Alice|Smith|Olivia|sample|555|1234|2027|refZX|invalid/i);
 assert.match(v,/wedding.*how much.*tour/);
 const c={side:'Received',provenance:'external_unverified',verified:true,suppressed:false,contactReview:false,threadStop:null,capturedDecision:null};
 assert.equal(draftGate(c),'');
 assert.match(draftGate({...c,verified:false,provenance:'internal_or_form'}),/staff member or automation/);
 assert.match(draftGate({...c,verified:false,provenance:'provider_notice'}),/not verified guest authorship/);
 assert.match(draftGate({...c,suppressed:true}),/Do not follow up/);
 assert.match(draftGate({...c,contactReview:true}),/Review the contact preferences/);
 assert.match(draftGate({...c,threadStop:'Staff replied'}),/later reply/);
 assert.match(draftGate({...c,side:'Sent'}),/reply is already recorded/);
});
test('Graph shadow and preview writes fail before even requesting a token or transport',async()=>{
 const original=globalThis.fetch,mode=process.env.HORSEHEAD_SEND_MODE,vercel=process.env.VERCEL_ENV;
 let calls=0;globalThis.fetch=async()=>{calls++;throw Error('Unexpected external network');};
 try {
  process.env.VERCEL_ENV='production';process.env.HORSEHEAD_SEND_MODE='shadow';
  await assert.rejects(createDraft('guest@example.invalid','Fixture','Fixture'),/disabled in shadow mode/);
  await assert.rejects(sendDraft('example'),/disabled in shadow mode/);
  await assert.rejects(projectTour({id:'example',starts_at:new Date(),ends_at:new Date()}),/disabled in shadow mode/);
  await assert.rejects(removeTour('example'),/disabled in shadow mode/);
  process.env.VERCEL_ENV='preview';process.env.HORSEHEAD_SEND_MODE='live';
  await assert.rejects(createDraft('guest@example.invalid','Fixture','Fixture'),/disabled in preview/);
  assert.equal(calls,0);
 } finally {globalThis.fetch=original;if(mode===undefined)delete process.env.HORSEHEAD_SEND_MODE;else process.env.HORSEHEAD_SEND_MODE=mode;if(vercel===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=vercel;}
});
