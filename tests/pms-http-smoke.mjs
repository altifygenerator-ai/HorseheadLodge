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
 const unauth=await request('/operations/integrations');assert.equal(unauth.status,307);assert.ok(unauth.headers.get('location')?.endsWith('/operations'));
 assert.equal((await request('/api/quickbooks/callback?code=fixture&state=fixture')).status,503);
 await sql`insert into public.venue_staff_users(email,name,role,password_hash) values('owner@example.test','Fixture Owner','owner','disabled'),('staff@example.test','Fixture Staff','staff','disabled')`;
 const fixturePassword='Fixture-password-only-123';
 const salt=Buffer.alloc(16,7);
 const passwordHash='scrypt:'+salt.toString('hex')+':'+scryptSync(fixturePassword,salt,64).toString('hex');
 await sql`update public.venue_staff_users set password_hash=${passwordHash} where email='owner@example.test'`;
 const postLogin=(password,requestOrigin=origin,site='same-origin')=>request('/operations/login',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded','origin':requestOrigin,'sec-fetch-site':site},body:new URLSearchParams({email:'owner@example.test',secret:password}).toString()});
 assert.equal((await postLogin(fixturePassword,'https://other.example','cross-site')).status,403);
 assert.equal((await postLogin(fixturePassword,'https://other.example','same-origin')).status,403);
 assert.equal((await postLogin(fixturePassword,'null','cross-site')).status,403);
 assert.equal((await request('/operations/integrations',{headers:{cookie:session('owner@example.test',1,Date.now()-1000)}})).status,307);
 assert.equal((await postLogin('x'.repeat(8300))).status,413);
 const wrong=await postLogin('incorrect-password');assert.equal(wrong.status,303);assert.ok(wrong.headers.get('location')?.endsWith('/operations?error=login'));
 assert.ok(!wrong.headers.get('set-cookie')?.includes('horsehead-operations='));
 const login=await postLogin(fixturePassword,'null');assert.equal(login.status,303);assert.equal(new URL(login.headers.get('location'),origin).pathname,'/operations');
 const cookie=login.headers.get('set-cookie')??'';assert.match(cookie,/horsehead-operations=/);assert.match(cookie,/HttpOnly/i);assert.match(cookie,/Secure/i);assert.match(cookie,/Path=\/operations/i);
 assert.match(cookie,/SameSite=Strict/i);assert.doesNotMatch(cookie,/Domain=/i);
 const actualCookie=cookie.match(/horsehead-operations=[^;]+/)?.[0];assert.ok(actualCookie);
 const landing=await request('/operations',{headers:{cookie:actualCookie}});assert.equal(landing.status,200);const dashboardHtml=await landing.text();assert.ok(dashboardHtml.includes('id="tours"'));assert.ok(dashboardHtml.replaceAll('<!-- -->','').includes('Signed in as Fixture Owner'),'Dashboard must render the signed-in owner');
 const diagnostics=await request('/operations/integrations',{headers:{cookie:actualCookie}});assert.equal(diagnostics.status,200);
 const outlookPath='/operations/integrations/outlook';
 assert.equal((await request(outlookPath)).status,307);
 assert.equal((await request(outlookPath,{headers:{cookie:session('staff@example.test')}})).status,307);
 const outlook=await request(outlookPath,{headers:{cookie:actualCookie}});
 assert.equal(outlook.status,200);assert.match(await outlook.text(),/Discovery is disabled/);
 console.log('PASS HTTP: Outlook discovery requires a named owner and fails closed without Graph staging settings');
 console.log('PASS HTTP: actual password form POST, cross-origin rejection, issued cookie, full dashboard navigation and diagnostics');
 if(process.env.CI){
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
   const page=await browser.newPage();
   await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
   page.setDefaultTimeout(12000);
   for(const width of [390,1440]){
    await page.setViewportSize({width,height:900});
    await page.goto(origin+'/operations');
    const submit=async password=>{
     await page.fill('input[name=email]','owner@example.test');
     await page.fill('input[name=secret]',password);
     await page.getByRole('button',{name:'Sign in',exact:true}).click();
    };
    await submit('wrong');await page.getByText('Check your sign-in details.').waitFor();
    await submit(fixturePassword);await page.getByText(/Signed in as Fixture Owner/).waitFor();
    await page.reload();await page.getByText(/Signed in as Fixture Owner/).waitFor();
    await page.locator('nav[aria-label=Operations] a[href="/operations/integrations"]').click();
    await page.getByRole('heading',{name:'Integration diagnostics'}).waitFor();
    await page.getByRole('button',{name:'Run connection and signed transport checks'}).click();
    await page.getByText('Read-only checks finished.').waitFor();
    const [config]=await sql`select count(*)::int as n from venue_integration_health where key like 'config_%'`;
    assert.equal(config.n,33);
    const graphConfig=await sql`select key,status from venue_integration_health where key like 'config_HORSEHEAD_GRAPH_%' order by key`;
    assert.equal(graphConfig.length,6);assert.ok(graphConfig.every(row=>row.status==='Missing'));
    await page.goto(origin+'/operations');
    await page.getByRole('link',{name:'Inventory calendar',exact:true}).click();
    await page.getByRole('heading',{name:'Inventory calendar'}).waitFor();
    for(const name of ['week','day','month']){
     await page.locator('a[aria-current="page"]').first().waitFor();
     await page.getByRole('link',{name:new RegExp('^'+name+'$','i')}).click();
     await page.locator('a[href*="view='+name+'"][aria-current="page"]').waitFor();
    }
    const block=async labels=>{
     for(const label of labels)await page.getByRole('checkbox',{name:label}).check();
     await page.getByRole('button',{name:'Add test block'}).click();
    };
    await block(['Main Lodge','Event venue']);
    await page.getByText(/Test block added/).waitFor();
    await block(['Main Lodge','Waterfall Cabin One']);
    await page.getByText(/Dates overlap/).waitFor();
    const [active]=await sql`select count(*)::int n from pms_private.rehearsal_block where released_at is null`;
    assert.equal(active.n,2);
    await page.getByRole('button',{name:'Release group'}).click();
    await page.getByText(/Test block released/).waitFor();
    const [released]=await sql`select count(*)::int n from pms_private.rehearsal_block where released_at is null`;
    assert.equal(released.n,0);
    console.log('PASS rehearsal calendar navigation, atomic overlap, release',width);
    await page.goto(origin+'/operations');
    await page.getByRole('button',{name:'Sign out'}).click();
    await page.locator('input[name=secret]').waitFor();
    await page.goto(origin+'/operations/integrations');await page.locator('input[name=secret]').waitFor();
    console.log('PASS Chrome login, refresh, diagnostics, logout',width);
   }
  }finally{await browser.close();}
 }
 assert.equal((await request('/operations/calendar',{headers:{cookie:session('staff@example.test')}})).status,307);
 const staff=await request('/operations/integrations',{headers:{cookie:session('staff@example.test')}});assert.equal(staff.status,307);
 const owner=await request('/operations/integrations',{headers:{cookie:session('owner@example.test')}});
 assert.equal(owner.status,200);
 assert.match(owner.headers.get('cache-control')??'',/no-store/);
 assert.match(owner.headers.get('x-robots-tag')??'',/noindex/);
 const html=await owner.text();assert.match(html,/Start \$1 sandbox checkout/);assert.match(html,/QuickBooks: 1/);assert.match(html,/Stripe: 1/);
 assert.match(html,/Preview configuration/);assert.match(html,/QUICKBOOKS_TOKEN_ENCRYPTION_KEY/);
 assert.ok(!html.includes(process.env.DATABASE_URL));assert.ok(!html.includes(process.env.QUICKBOOKS_WEBHOOK_VERIFIER));
 assert.ok(!html.includes(process.env.STRIPE_WEBHOOK_SECRET));assert.ok(!html.includes(process.env.HORSEHEAD_STAFF_SECRET));
 await sql`update public.venue_staff_users set session_version=2 where email='owner@example.test'`;
 assert.equal((await request('/operations/integrations',{headers:{cookie:session('owner@example.test')}})).status,307);
 console.log('PASS HTTP: owner-only dashboard, unauthorized/stale staff session rejection, privacy headers, no secret leakage');
}
try{await main();}finally{server.kill('SIGTERM');await sql.end();}
