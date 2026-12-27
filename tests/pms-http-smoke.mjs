import assert from 'node:assert/strict';
import {createHmac,scryptSync} from 'node:crypto';
import postgres from 'postgres';
import {spawn} from 'node:child_process';
const dbUrl=new URL(process.env.DATABASE_URL??'http://invalid');
assert.equal(dbUrl.hostname,'127.0.0.1');
assert.equal(dbUrl.pathname,'/horsehead_http_fixture');
assert.equal(process.env.HORSEHEAD_DISPOSABLE_TEST,'true');
assert.equal(process.env.HORSEHEAD_SEND_MODE,'shadow');
assert.equal(process.env.NEXT_PUBLIC_SITE_LIVE,'false');
assert.equal(process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE,'false');
const sql=postgres(process.env.DATABASE_URL,{max:1,prepare:false});
const origin='http://127.0.0.1:3218';
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3218'],{stdio:'inherit'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const request=(path,opts={})=>fetch(origin+path,{redirect:'manual',signal:AbortSignal.timeout(10000),...opts});
const mac=(secret,body,encoding)=>createHmac('sha256',secret).update(body).digest(encoding);
async function assertPrivateRedirect(response){
 const html=await response.text();
 if(response.status===307) assert.equal(new URL(response.headers.get('location'),origin).pathname,'/operations');
 else {
  assert.equal(response.status,200,'Streamed protected redirects may be HTTP 200');
  assert.match(html,/<meta id="__next-page-redirect" http-equiv="refresh" content="1;url=\/operations"\/?\s*>/);
  assert.match(html,/NEXT_REDIRECT;replace;\/operations;307;/);
 }
 assert.match(response.headers.get('cache-control')??'',/no-store/);
 for(const marker of ['Start $1 sandbox checkout','Run connection and signed transport checks','Preview configuration','Email Olivia a setup code','Inbox reply'])assert.ok(!html.includes(marker),'Unauthorized response leaked private controls');
}
const stripePost=async(body,sign=true,time=Math.floor(Date.now()/1000))=>{
 const raw=JSON.stringify(body);
 return request('/api/webhooks/stripe',{method:'POST',headers:{'content-type':'application/json','stripe-signature':sign?'t='+time+',v1='+mac(process.env.STRIPE_WEBHOOK_SECRET,time+'.'+raw,'hex'):'invalid'},body:raw});
};
const qboPost=async(body,sign=true)=>{
 const raw=JSON.stringify(body);
 return request('/api/webhooks/quickbooks',{method:'POST',headers:{'content-type':'application/json','intuit-signature':sign?mac(process.env.QUICKBOOKS_WEBHOOK_VERIFIER,raw,'base64'):'invalid'},body:raw});
};
const session=(email,version=1,until=Date.now()+600000)=>{
 const payload=Buffer.from(JSON.stringify({email,version,until})).toString('base64url');
 return 'horsehead-operations='+payload+'.'+mac(process.env.HORSEHEAD_STAFF_SECRET,payload,'base64url');
};
const stripe={object:'event',id:'evt_http_fixture',type:'payment_intent.succeeded',livemode:false,account:'acct_fixture',data:{object:{id:'pi_fixture',customer_email:'notstored@example.test'}}};
const qbo={specversion:'1.0',id:'evt_qbo_fixture',type:'qbo.invoice.update.v1',intuitaccountid:'12345',intuitentityid:'42'};
async function main(){
 let ready=false;
 for(let i=0;i<60;i++){
  try{if((await request('/')).ok){ready=true;break;}}catch{}
  if(server.exitCode!==null)break;
  await pause(500);
 }
 assert.ok(ready,'Next.js test server failed to start');
 assert.equal((await request('/book-cabin')).status,404);
 for(const route of ['quote','checkout','receipt','run'])assert.equal((await request('/api/native-cabin/'+route,{method:'POST'})).status,404);
 assert.equal((await stripePost(stripe,false)).status,401);
 assert.equal((await stripePost(stripe,true,Math.floor(Date.now()/1000)-600)).status,401);
 assert.equal((await stripePost({...stripe,livemode:true})).status,403);
 assert.equal((await stripePost({...stripe,account:'acct_other'})).status,403);
 const deliveries=await Promise.all([stripePost(stripe),stripePost(stripe)]);
 assert.ok(deliveries.every(r=>r.status===200));
 assert.equal((await qboPost([qbo],false)).status,401);
 assert.equal((await qboPost([{...qbo,intuitaccountid:'99999'}])).status,200);
 assert.equal((await qboPost([qbo])).status,200);
 assert.equal((await qboPost([qbo])).status,200);
 const rows=await sql`select provider,account_id,event_id,entity_id,state from pms_private.webhook_inbox order by provider`;
 assert.equal(rows.length,2);assert.ok(rows.every(r=>r.state==='pending'));assert.equal(rows[1].entity_id,'pi_fixture');
 const [counts]=await sql`select (select count(*)::int from pms_private.reservation) reservations,(select count(*)::int from pms_private.customer) customers,(select count(*)::int from pms_private.payment_snapshot) snapshots,(select count(*)::int from pms_private.sandbox_checkout_run) checkout_runs`;
 assert.deepEqual({...counts},{reservations:0,customers:0,snapshots:0,checkout_runs:0});
 console.log('PASS HTTP: signature checks, stale/live/wrong-account rejection, concurrent duplicate delivery, realm filtering, no booking or customer mutations');
 for(const outcome of ['checkout_returned','checkout_canceled','sandbox_connected','authorization_rejected','authorization_failed']){
  const response=await request('/operations/integrations?result='+outcome);
  assert.equal(response.status,200);
  const page=await response.text();
  assert.ok(page.includes('Continue to diagnostics'));
  for(const privateText of ['Preview configuration','Start $1 sandbox checkout','Run connection and signed transport checks','Sandbox company authorized.'])assert.ok(!page.includes(privateText));
  assert.match(response.headers.get('cache-control')??'',/no-store/);
 }
 await assertPrivateRedirect(await request('/operations/integrations'));
 assert.equal((await request('/api/quickbooks/callback?code=fixture&state=fixture')).status,503);
 await sql`insert into public.venue_staff_users(email,name,role,password_hash) values('owner@example.test','Fixture Owner','owner','disabled'),('staff@example.test','Fixture Staff','staff','disabled'),('manager@example.test','Fixture Manager','manager','disabled')`;
 const fixturePassword='Fixture-password-only-123';
 const salt=Buffer.alloc(16,7);
 const passwordHash='scrypt:'+salt.toString('hex')+':'+scryptSync(fixturePassword,salt,64).toString('hex');
 await sql`update public.venue_staff_users set password_hash=${passwordHash} where email='owner@example.test'`;
 const postLogin=(password,requestOrigin=origin,site='same-origin')=>request('/operations/login',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded','origin':requestOrigin,'sec-fetch-site':site},body:new URLSearchParams({email:'owner@example.test',secret:password}).toString()});
 assert.equal((await postLogin(fixturePassword,'https://other.example','cross-site')).status,403);
 assert.equal((await postLogin(fixturePassword,'https://other.example','same-origin')).status,403);
 assert.equal((await postLogin(fixturePassword,'null','cross-site')).status,403);
 await assertPrivateRedirect(await request('/operations/integrations',{headers:{cookie:session('owner@example.test',1,Date.now()-1000)}}));
 assert.equal((await postLogin('x'.repeat(8300))).status,413);
 const wrong=await postLogin('incorrect-password');assert.equal(wrong.status,303);assert.ok(wrong.headers.get('location')?.endsWith('/operations?error=login'));
 assert.ok(!wrong.headers.get('set-cookie')?.includes('horsehead-operations='));
 const login=await postLogin(fixturePassword,'null');assert.equal(login.status,303);assert.equal(new URL(login.headers.get('location'),origin).pathname,'/operations');
 const cookie=login.headers.get('set-cookie')??'';assert.match(cookie,/horsehead-operations=/);assert.match(cookie,/HttpOnly/i);assert.match(cookie,/Secure/i);assert.match(cookie,/Path=\/operations/i);
 assert.match(cookie,/SameSite=Strict/i);assert.doesNotMatch(cookie,/Domain=/i);
 const actualCookie=cookie.match(/horsehead-operations=[^;]+/)?.[0];assert.ok(actualCookie);
 const landing=await request('/operations',{headers:{cookie:actualCookie}});assert.equal(landing.status,200);const dashboardHtml=await landing.text();assert.match(dashboardHtml,/<h1>Overview<\/h1>/);assert.match(dashboardHtml,/Fixture Owner/);assert.match(dashboardHtml,/Sign out/);assert.doesNotMatch(dashboardHtml,/We could not load the calendar and inbox/);const toursPage=await request('/operations?tab=tours',{headers:{cookie:actualCookie}});assert.equal(toursPage.status,200);assert.match(await toursPage.text(),/id="tours"/);
 const diagnostics=await request('/operations/integrations',{headers:{cookie:actualCookie}});assert.equal(diagnostics.status,200);
 const outlookPath='/operations/integrations/outlook';
 await assertPrivateRedirect(await request(outlookPath));
 await assertPrivateRedirect(await request(outlookPath,{headers:{cookie:session('staff@example.test')}}));
 const outlook=await request(outlookPath,{headers:{cookie:actualCookie}});
 assert.equal(outlook.status,200);assert.match(await outlook.text(),/Discovery is disabled/);
 console.log('PASS HTTP: Outlook discovery requires a named owner and fails closed without Graph staging settings');
 console.log('PASS HTTP: actual password form POST, cross-origin rejection, issued cookie, full dashboard navigation and diagnostics');
 if(process.env.CI){
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({...(process.env.HORSEHEAD_TEST_CHROME_PATH?{executablePath:process.env.HORSEHEAD_TEST_CHROME_PATH}:{channel:'chrome'}),headless:true});
  try{
   const page=await browser.newPage();
   await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
   page.setDefaultTimeout(12000);
   // Validate the actual server-action response and then load its same-origin
   // target. Next can abort its Flight redirect fetch in headless interception;
   // never retry a committed POST simply to make a navigation assertion pass.
   const action=async(button,path,result)=>{
    const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&r.url().startsWith(origin+'/operations')),button.click()]);
    assert.equal(response.status(),303);
    const target=response.headers()['x-action-redirect']?.split(';')[0]??response.headers().location;
    assert.ok(target,'Missing action redirect');
    const url=new URL(target,origin);assert.equal(url.origin,origin);assert.equal(url.pathname,path);
    if(result)assert.equal(url.searchParams.get('result'),result);
    await page.goto(url.href);
   };
   for(const width of [390,1440]){
    await page.setViewportSize({width,height:900});
    await page.goto(origin+'/operations');
    const submit=async password=>{
     await page.fill('input[name=email]','owner@example.test');
     await page.fill('input[name=secret]',password);
     await page.getByRole('button',{name:'Sign in',exact:true}).click();
    };
    await submit('wrong');await page.getByText('Check your sign-in details.').waitFor();
    await submit(fixturePassword);await page.getByText(/Fixture Owner/).first().waitFor({state:'attached'});await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
    await page.reload();await page.getByText(/Fixture Owner/).first().waitFor({state:'attached'});await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
    const department=async name=>{const link=page.getByRole('navigation',{name:'Lodge departments'}).getByRole('link',{name,exact:true});if(!await link.isVisible())await page.getByRole('button',{name:'Menu',exact:true}).click();await link.click();};
    await department('Settings');
    await page.getByRole('link',{name:'Integration diagnostics',exact:true}).first().click();
    await page.getByRole('heading',{name:'Integration diagnostics'}).waitFor();
    await page.waitForLoadState('networkidle');
    await action(page.getByRole('button',{name:'Run connection and signed transport checks'}),'/operations/integrations','checks_completed');
    await page.getByText('Read-only checks finished.').waitFor();
    const [config]=await sql`select count(*)::int as n from venue_integration_health where key like 'config_%'`;
    assert.equal(config.n,33);
    const graphConfig=await sql`select key,status from venue_integration_health where key like 'config_HORSEHEAD_GRAPH_%' order by key`;
    assert.equal(graphConfig.length,6);assert.ok(graphConfig.every(row=>row.status==='Missing'));
    await page.goto(origin+'/operations');
    await department('Calendar');
    await page.getByRole('heading',{name:'Lodge calendar'}).waitFor();
    for(const name of ['week','day','month']){
     const viewLink=page.getByRole('link',{name:new RegExp('^'+name+'$','i')});
     const href=await viewLink.getAttribute('href');assert.ok(href);const viewUrl=new URL(href,origin);assert.equal(viewUrl.origin,origin);assert.equal(viewUrl.searchParams.get('view'),name);
     await page.goto(viewUrl.href);
     await page.locator('a[href*="view='+name+'"][aria-current="page"]').waitFor();
    }
    const block=async (labels,result)=>{
     for(const label of labels)await page.getByRole('checkbox',{name:label}).check();
     await action(page.getByRole('button',{name:'Save preview hold'}),'/operations/calendar',result);
    };
    await block(['Main Lodge','Event venue'],'added');
    await page.getByText(/Preview hold added/).waitFor();
    await block(['Main Lodge','Waterfall Cabin One'],'conflict');
    await page.getByText(/Dates overlap/).waitFor();
    const [active]=await sql`select count(*)::int n from pms_private.rehearsal_block where released_at is null`;
    assert.equal(active.n,2);
    page.once('dialog',dialog=>dialog.accept());
    await action(page.getByRole('button',{name:'Release group'}),'/operations/calendar','released');
    await page.getByText(/Preview hold released/).waitFor();
    const [released]=await sql`select count(*)::int n from pms_private.rehearsal_block where released_at is null`;
    assert.equal(released.n,0);
    console.log('PASS rehearsal calendar navigation, atomic overlap, release',width);
    if(width===1440){
     await page.goto(origin+'/operations/windows');
     await page.getByRole('heading',{name:'Wedding date offers and holds'}).waitFor();
     const hold=async(name,result)=>{
      await page.fill('input[name=label]',name);
      await page.fill('input[name=start]','2031-10-04T12:00');
      await page.fill('input[name=end]','2031-10-05T10:00');
      await page.fill('input[name=price]','1000');
      await page.check('input[name=verified]');
      await page.selectOption('select[name=holdHours]','24');
      await page.check('input[name=holdVerified]');
      await action(page.getByRole('button',{name:'Save private offer or hold'}),'/operations/windows',result);
     };
     await hold('Fixture venue hold','held');
     await hold('Overlapping fixture hold','overlap');
     const [venue]=await sql`select id,state,public_listing,expires_at from venue_event_windows where label='Fixture venue hold'`;
     assert.equal(venue.state,'held');assert.equal(venue.public_listing,false);assert.ok(venue.expires_at>new Date());
     await page.goto(origin+'/operations?tab=invoices#draft');
     await page.getByText('Local draft only. Saving won’t bill the guest, email them or hold dates.').waitFor();
     const invoice=page.locator('form').filter({has:page.getByRole('button',{name:'Save draft',exact:true})});
     await invoice.locator('input[name=name]').fill('Synthetic Fixture Guest');
     await invoice.locator('input[name=email]').fill('fixture@example.test');
     await invoice.locator('input[name=desc]').fill('Fixture deposit');
     await invoice.locator('input[name=day]').fill('2031-10-04');
     await invoice.locator('input[name=due]').fill('2031-09-01');
     await invoice.locator('input[name=amount]').fill('250');
     await invoice.locator('select[name=bookingLink]').selectOption('event:'+venue.id);
     await invoice.locator('select[name=milestone]').selectOption('deposit');
     await invoice.locator('input[name=contractRef]').fill('Fixture signed agreement');
     await invoice.locator('input[name=contractVerified]').check();
     await action(invoice.getByRole('button',{name:'Save draft',exact:true}),'/operations');
     const [draft]=await sql`select event_window_id,payment_milestone,contract_reviewed_at,amount::text from pms_private.desk_drafts where customer='Synthetic Fixture Guest'`;
     assert.ok(draft,'Local invoice draft was not saved');assert.equal(draft.event_window_id,venue.id);assert.equal(draft.payment_milestone,'deposit');assert.ok(draft.contract_reviewed_at);assert.equal(Number(draft.amount),250);
     assert.equal((await sql`select count(*)::int n from pms_private.invoice_queue`)[0].n,0);
     console.log('PASS linked local invoice milestone and staff contract review, no provider posting');
     await page.goto(origin+'/operations/availability');
     await page.getByRole('heading',{name:'Lodging availability'}).waitFor();
     await page.waitForLoadState('networkidle');
     await page.getByRole('checkbox',{name:'Main Lodge',exact:true}).check();
     await page.selectOption('select[name=reason]','Wedding package');
     await page.fill('input[name=detail]','Fixture linkage only');
     await page.selectOption('select[name=wedding]',venue.id);
     await page.fill('input[name=start]','2031-10-04');
     await page.fill('input[name=end]','2031-10-05');
     const invalid=await page.getByRole('button',{name:'Save local restriction'}).evaluate(b=>Array.from(b.form.elements).filter(e=>e.validity&&!e.validity.valid).map(e=>({name:e.name,reason:e.validationMessage})));
     assert.deepEqual(invalid,[],'Cabin restriction form invalid');
     page.once('dialog',dialog=>dialog.accept());
     await action(page.getByRole('button',{name:'Save local restriction'}),'/operations/availability','saved');
     const [linked]=await sql`select id,wedding,expires_at from pms_private.desk_closure where detail='Fixture linkage only'`;
     assert.equal(linked.wedding,venue.id);assert.equal(+linked.expires_at,+venue.expires_at);
     await page.goto(origin+'/operations/windows');
     page.once('dialog',dialog=>dialog.accept());
     await action(page.getByRole('button',{name:'Release venue hold'}),'/operations/windows','release_cabins');
     await page.goto(origin+'/operations/availability');
     page.once('dialog',dialog=>dialog.accept());
     await action(page.getByRole('button',{name:'Release restriction'}),'/operations/availability','released');
     const [releasedRestriction]=await sql`select released_at from pms_private.desk_closure where id=${linked.id}`;
     assert.ok(releasedRestriction.released_at);
     await page.goto(origin+'/operations/windows');
     page.once('dialog',dialog=>dialog.accept());
     await action(page.getByRole('button',{name:'Release venue hold'}),'/operations/windows','released');
     const [releasedVenue]=await sql`select state,expires_at from venue_event_windows where id=${venue.id}`;
     assert.equal(releasedVenue.state,'open');assert.equal(releasedVenue.expires_at,null);
     // Activation is fixture-only; a native-sellable cabin must still be pausable.
     await sql`update pms_private.resource set active=true where id='main-lodge'`;
     await page.goto(origin+'/operations/availability');
     await page.getByRole('checkbox',{name:'Main Lodge',exact:true}).check();
     await page.selectOption('select[name=mode]','pause');
     await page.selectOption('select[name=reason]','Maintenance');
     await page.fill('input[name=detail]','Fixture pause active cabin');
     page.once('dialog',dialog=>dialog.accept());
     await action(page.getByRole('button',{name:'Save local restriction'}),'/operations/availability','saved');
     const [pause]=await sql`select departure,released_at from pms_private.desk_closure where detail='Fixture pause active cabin'`;
     assert.equal(pause.departure,null);assert.equal(pause.released_at,null);
     page.once('dialog',dialog=>dialog.accept());
     await action(page.getByRole('button',{name:'Release restriction'}),'/operations/availability','released');
     console.log('PASS private venue hold, overlap, linked cabin expiry, release and active-cabin pause');
    }
    if(width===1440){
     await page.goto(origin+'/operations/setup');
     const shared=page.locator('article').filter({hasText:'General staff'});
     assert.ok(await shared.count());
     assert.equal(await page.getByText('Fixture employee').count(),0);
     const [retired]=await sql`select u.enabled,u.session_version,i.digest,i.activated_at from venue_staff_users u join pms_private.preview_invite i using(email) where u.email='olivia@horseheadlakelodge.com'`;
     assert.equal(retired.enabled,false);assert.equal(retired.digest,null);assert.equal(retired.activated_at,null);assert.ok(retired.session_version>1);
     await shared.locator('input[name=password]').fill(fixturePassword);
     await shared.locator('input[name=repeat]').fill(fixturePassword);
     await action(shared.getByRole('button',{name:'Set password and enable login'}),'/operations/setup');
     const [activated]=await sql`select role,enabled from venue_staff_users where email='staff@horseheadlakelodge.com'`;
     assert.equal(activated.role,'staff');assert.equal(activated.enabled,true);
     console.log('PASS owner-only shared login activation and retained retired employee record');
     // Replay the actual management Server Action with a shared-staff session.
     // An explicitly suppressed synthetic guest ensures even the management
     // test stops before AI/provider calls or any outgoing message.
     await sql`insert into pms_private.outlook_history(message_id,folder,thread_id,received_at,sender,subject,body_text) values('staff-role-fixture','website','staff-role-thread',now(),'staff-role-fixture@example.invalid','Staff role guard fixture','Can we schedule a tour?')`;
     await sql`insert into pms_private.contact_suppression(normalized_destination,channel,reason) values('staff-role-fixture@example.invalid','email','test fixture') on conflict do nothing`;
     await sql`insert into pms_private.desk_correspondence(mid,thread,subject,side,body,stamp) values('staff-role-fixture','staff-role-thread','Staff role guard fixture','Received','Can we schedule a tour?',now())`;
     await page.goto(origin+'/operations?tab=history&q=Staff%20role%20guard%20fixture');
     await page.getByText(/^Received · Staff role guard fixture/).click();
     await page.getByRole('checkbox',{name:/I checked the original Outlook sender/}).check();
     const [replyResponse]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&r.url().startsWith(origin+'/operations')),
      page.getByRole('button',{name:'Prepare reply',exact:true}).click()
     ]);
     assert.equal(replyResponse.status(),200);
     await page.getByText(/Do not follow up\. Review the guest’s contact preferences/).waitFor();
     const replyRequest=replyResponse.request(),replyHeaders=await replyRequest.allHeaders();
     assert.ok(replyHeaders['next-action'],'Missing actual server action reference');
     const replayHeaders=Object.fromEntries(Object.entries(replyHeaders).filter(([key])=>['next-action','next-router-state-tree','content-type','origin','accept','referer'].includes(key)));
     const replay=await request('/operations?tab=history&q=Staff%20role%20guard%20fixture',{method:'POST',headers:{...replayHeaders,cookie:session('staff@example.test')},body:replyRequest.postDataBuffer()});
     assert.equal(replay.status,200);
     assert.match(await replay.text(),/Management access required\./,'Shared staff must fail at the server before correspondence or model access');
     console.log('PASS direct concierge action replay denied for shared staff while owner suppression still works');

    }
    await page.goto(origin+'/operations');
    await action(page.getByRole('button',{name:'Sign out'}),'/operations');
    await page.locator('input[name=secret]').waitFor();
    await page.goto(origin+'/operations/integrations');await page.locator('input[name=secret]').waitFor();
    console.log('PASS Chrome login, refresh, diagnostics, logout',width);
    if(width===1440){
     await page.goto(origin+'/operations');
     await page.fill('input[name=email]','staff@horseheadlakelodge.com');
     await page.fill('input[name=secret]',fixturePassword);
     await page.getByRole('button',{name:'Sign in',exact:true}).click();
     await page.getByText(/General staff/).first().waitFor({state:'attached'});
     const nav=page.getByRole('navigation',{name:'Lodge departments'});
     for(const name of ['Calendar','Lodging','Tours','Accounting','Inquiries'])assert.equal(await nav.getByRole('link',{name,exact:true}).count(),1);
     for(const name of ['Settings','Reports','Inbox','Contacts'])assert.equal(await nav.getByRole('link',{name,exact:true}).count(),0);
     await sql`insert into venue_legacy_leads(legacy_key,snapshot,row_no,name,email,phone_raw,source_raw,event_type_raw,inquiry_date) values('shared-test-lead','fixture',1,'Fixture Wedding Lead','fixture-contact@example.test','5550100','Website Form','Wedding','2031-09-01')`;
     await page.goto(origin+'/operations');
     const recentWeddings=page.getByRole('link',{name:/Recent wedding inquiries/});
     assert.equal(await recentWeddings.getAttribute('href'),'/operations?tab=events#couples');
     await recentWeddings.click();
     await page.getByRole('heading',{name:'Couples & inquiries'}).waitFor();
     assert.equal(await page.getByRole('link',{name:'Wedding inquiries',exact:true}).getAttribute('href'),'/operations?tab=events#couples');
     await page.goto(origin+'/operations?tab=inquiries');
     const importedWeddings=page.getByRole('link',{name:'Review imported wedding inquiries →',exact:true});
     assert.equal(await importedWeddings.getAttribute('href'),'/operations?tab=events#couples');
     await importedWeddings.click();
     await page.getByRole('heading',{name:'Couples & inquiries'}).waitFor();
     await page.goto(origin+'/operations?tab=search&q=fixture-contact%40example.test');
     await page.getByRole('heading',{name:'Search results',exact:true}).waitFor();
     await page.getByRole('link',{name:/Fixture Wedding Lead/}).waitFor();
     assert.equal(await page.getByRole('link',{name:'Correspondence',exact:true}).count(),0);
     await page.goto(origin+'/operations/calendar');
     await page.getByRole('heading',{name:'Lodge calendar'}).waitFor();
     assert.equal(await page.getByRole('link',{name:'Manage cabin restrictions'}).count(),0);
     assert.equal(await page.getByRole('button',{name:'Save preview hold'}).count(),0);
     await page.goto(origin+'/operations?tab=tours');
     await page.getByRole('heading',{name:'Tours',exact:true}).waitFor();
     await page.locator('#book').waitFor();
     assert.equal(await page.getByText('Set recurring tour hours',{exact:true}).count(),0);
     await page.goto(origin+'/operations?tab=invoices#draft');
     const form=page.locator('form').filter({has:page.getByRole('button',{name:'Save draft',exact:true})});
     await form.locator('input[name=name]').fill('Shared staff fixture');
     await form.locator('input[name=email]').fill('staff-fixture@example.test');
     await form.locator('input[name=desc]').fill('Shared staff local invoice');
     await form.locator('input[name=day]').fill('2031-10-04');
     await form.locator('input[name=due]').fill('2031-09-01');
     await form.locator('input[name=amount]').fill('42');
     await action(form.getByRole('button',{name:'Save draft',exact:true}),'/operations');
     const [staffDraft]=await sql`select author,amount::text from pms_private.desk_drafts where customer='Shared staff fixture'`;
     assert.ok(staffDraft);assert.equal(staffDraft.author,'staff@horseheadlakelodge.com');assert.equal(Number(staffDraft.amount),42);
     assert.equal(await page.getByRole('button',{name:'Check QuickBooks',exact:true}).count(),0);
     assert.equal(await page.getByRole('button',{name:'Create in QuickBooks without emailing'}).count(),0);
     await action(page.getByRole('button',{name:'Sign out'}),'/operations');
     console.log('PASS actual shared staff login, read-only calendar, tour booking screen, local invoice draft, no provider/admin access');
    }
   }
  }finally{await browser.close();}
 }
 const staffCalendar=await request('/operations/calendar',{headers:{cookie:session('staff@example.test')}});assert.equal(staffCalendar.status,200);const staffHtml=await staffCalendar.text();assert.match(staffHtml,/<h1>Lodge calendar<\/h1>/);assert.doesNotMatch(staffHtml,/Manage cabin restrictions|Save preview hold|Calendar connections/);
 const staffStays=await request('/operations/stays',{headers:{cookie:session('staff@example.test')}});assert.equal(staffStays.status,200);assert.doesNotMatch(await staffStays.text(),/Pause rentals or block dates/);
 const staffSms=await request('/operations/sms-handoff',{headers:{cookie:session('staff@example.test')}});assert.ok([404,200].includes(staffSms.status));assert.doesNotMatch(await staffSms.text(),/<h1>Guest text handoff<\/h1>/);
 const managerSms=await request('/operations/sms-handoff',{headers:{cookie:session('manager@example.test')}});assert.equal(managerSms.status,200);assert.match(await managerSms.text(),/Guest text handoff/);
 for(const path of ['/operations/windows','/operations/availability']){
  await assertPrivateRedirect(await request(path,{headers:{cookie:session('staff@example.test')}}));
  const manager=await request(path,{headers:{cookie:session('manager@example.test')}});
  assert.equal(manager.status,200);assert.doesNotMatch(await manager.text(),/Sign in to the lodge desk/);
 }
 await assertPrivateRedirect(await request('/operations/integrations',{headers:{cookie:session('staff@example.test')}}));
 await assertPrivateRedirect(await request('/operations/integrations',{headers:{cookie:session('manager@example.test')}}));
 await assertPrivateRedirect(await request('/operations/integrations/outlook',{headers:{cookie:session('manager@example.test')}}));
 await assertPrivateRedirect(await request('/operations/channels',{headers:{cookie:session('manager@example.test')}}));
 const managerCalendar=await request('/operations/calendar',{headers:{cookie:session('manager@example.test')}});assert.equal(managerCalendar.status,200);assert.match(await managerCalendar.text(),/<h1>Lodge calendar<\/h1>/);
 const owner=await request('/operations/integrations',{headers:{cookie:session('owner@example.test')}});
 assert.equal(owner.status,200);
 assert.match(owner.headers.get('cache-control')??'',/no-store/);
 assert.match(owner.headers.get('x-robots-tag')??'',/noindex/);
 const html=await owner.text();assert.match(html,/Start \$1 sandbox checkout/);assert.match(html,/QuickBooks: 1/);assert.match(html,/Stripe: 1/);
 assert.match(html,/Preview configuration/);assert.match(html,/QUICKBOOKS_TOKEN_ENCRYPTION_KEY/);
 assert.ok(!html.includes(process.env.DATABASE_URL));assert.ok(!html.includes(process.env.QUICKBOOKS_WEBHOOK_VERIFIER));
 assert.ok(!html.includes(process.env.STRIPE_WEBHOOK_SECRET));assert.ok(!html.includes(process.env.HORSEHEAD_STAFF_SECRET));
 await sql`update public.venue_staff_users set session_version=2 where email='owner@example.test'`;
 await assertPrivateRedirect(await request('/operations/integrations',{headers:{cookie:session('owner@example.test')}}));
 console.log('PASS HTTP: owner-only dashboard, unauthorized/stale staff session rejection, privacy headers, no secret leakage');
}
try{await main();}finally{server.kill('SIGTERM');await sql.end();}
