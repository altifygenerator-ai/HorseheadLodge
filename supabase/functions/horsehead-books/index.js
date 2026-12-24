import {canonicalDesk,invoiceConflict} from './policy.js';
import postgres from 'npm:postgres@3.4.7';
const sql=postgres(Deno.env.get('SUPABASE_DB_URL'),{prepare:false,max:4,idle_timeout:5,connect_timeout:4});
const base='https://jfvogwrrvvgzllnrxkgn.supabase.co/functions/v1/horsehead-books';
const desk=()=>canonicalDesk(Deno.env.get('HHL_STAFF_DESK_ORIGIN')??'https://horseheadlodge.vercel.app');
const id=Deno.env.get('HHL_INTUIT_PROD_ID'), secret=Deno.env.get('HHL_INTUIT_PROD_SECRET');
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const fail=(status=400)=>new Response('Connection not completed. Return to the lodge dashboard and start again.',{status,headers});
const go=(location,cookie='')=>new Response(null,{status:303,headers:{...headers,location,...(cookie?{'set-cookie':cookie}:{})}});
const nonce=()=>crypto.randomUUID()+crypto.randomUUID();
async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('')}
async function request(url,options){
 const res=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(9000)});
 if(!res.ok){const f=await res.json().catch(()=>({}));await log('http'+res.status,String(f?.Fault?.Error?.[0]?.code||'unknown').slice(0,12));throw Error('provider')}
 const result=await res.json();if(result.Fault)throw Error('fault');return result;
}
async function exchange(fields){
 const data=await request('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer',{method:'POST',headers:{Authorization:'Basic '+btoa(id+':'+secret),Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)});
 if(!data.access_token||!data.refresh_token)throw Error('token');
 return {access:data.access_token,refresh:data.refresh_token,until:Date.now()+data.expires_in*1000};
}
async function storeLink(realm,tokens,actor){
 await sql.begin(async tx=>{
 await tx`select pg_advisory_xact_lock(89735427)`;
 const [row]=await tx`select * from pms_private.qbo_live_link for update`;
 if(row&&row.realm!==realm)throw Error();
 if(row){await tx`select vault.update_secret(${row.secret_id}::uuid,${JSON.stringify(tokens)})`;
 await tx`update pms_private.qbo_live_link set actor=${actor},connected_at=now()`;}
 else await tx`insert into pms_private.qbo_live_link(realm,secret_id,actor) values(${realm},vault.create_secret(${JSON.stringify(tokens)},'hhl_intuit_oauth'),${actor})`;
 });
}
async function log(step,code=''){await sql`insert into pms_private.qbo_live_log(step,code) values(${step},${code})`}
async function verify(realm,access,actor){
 const cutoff=new Date();await log('company');
 const get=path=>request('https://quickbooks.api.intuit.com/v3/company/'+realm+'/'+path,{headers:{Authorization:'Bearer '+access,Accept:'application/json'}});
 const company=(await get('companyinfo/'+realm)).CompanyInfo;
 if(!company?.CompanyName?.toLowerCase().includes('horsehead'))throw Error('wrong company');
 const rows=await sql`select distinct on(invoice_id) split_part(invoice_id,':',2) as uid,doc,due::text,total,open_balance from pms_private.qbo_invoice_observation order by invoice_id,observed_on desc`;
 const seen=new Map(), evidence=[];
 for(const kind of ['Invoice','Payment','CreditMemo','RefundReceipt']){
 await log(kind);
 for(let start=1;start<=50001;start+=200){
 const page=(await get('query?query='+encodeURIComponent('select * from '+kind+' startposition '+start+' maxresults 200'))).QueryResponse;
 if(!page)throw Error();
 for(const item of page[kind]||[]){
 if(kind==='Invoice'&&String(item.Id)==='16594'&&item.TotalAmt===0&&item.Balance===0){await log('test_roundtrip',String(item.Id));continue}
 if(kind==='Invoice')seen.set(String(item.Id),item);
 const links=(item.Line||[]).flatMap(l=>(l.LinkedTxn||[]).map(x=>({id:x.TxnId,type:x.TxnType,amount:l.Amount})));
 evidence.push({kind,ref:String(item.Id),data:{customer:item.CustomerRef?.value,display:item.CustomerRef?.name,paymentRef:item.PaymentRefNum,note:kind==='RefundReceipt'||item.UnappliedAmt>0?(item.PrivateNote||'').slice(0,300):undefined,items:kind==='RefundReceipt'?(item.Line||[]).map(x=>[x.SalesItemLineDetail?.ItemRef?.name,x.Description?.slice(0,100)]):undefined,doc:item.DocNumber,date:item.TxnDate,due:item.DueDate,deposit:item.Deposit,total:item.TotalAmt,balance:item.Balance,unapplied:item.UnappliedAmt,currency:item.CurrencyRef?.value,links,related:item.LinkedTxn}});
 }
 if((page[kind]||[]).length<200)break;
 if(start===50001)throw Error();
 }
 }
 const exc=evidence.filter(x=>x.kind==='RefundReceipt'||Number(x.data.unapplied)>0);
 for(const type of ['Deposit']){
 await log(type);
 for(let start=1;start<=10001;start+=500){
 const page=(await get('query?query='+encodeURIComponent('select * from '+type+' startposition '+start+' maxresults 500'))).QueryResponse;
 if(!page)throw Error();
 for(const a of page[type]||[]){
 const ids=[a.CustomerRef?.value,a.EntityRef?.type==='Customer'?a.EntityRef?.value:null];
 const lines=(a.Line||[]).flatMap(l=>(l.LinkedTxn||[]));
 for(const x of exc){
 const direct=lines.some(l=>l.TxnType===x.kind&&String(l.TxnId)===x.ref);
 const customer=x.data.customer&&ids.includes(x.data.customer);
 if(direct)(x.data.sources??=[]).push({type,ref:a.Id,dt:a.TxnDate,total:a.TotalAmt,direct});
 }
 }
 if((page[type]||[]).length<500)break;if(start===10001)throw Error('incomplete');
 }
 }
 await log('compare');
 let matched=0,diff=0;
 for(const r of rows){
 const i=seen.get(r.uid);
 if(i&&i.DocNumber===r.doc&&Number(i.TotalAmt)===Number(r.total)&&Number(i.Balance)===Number(r.open_balance)&&(i.DueDate??null)===r.due)matched++;
 else diff++;
 seen.delete(r.uid);
 }
 diff+=seen.size;
 if(evidence.filter(x=>x.kind==='Invoice').length<700||evidence.filter(x=>x.kind==='Payment').length<1800)throw Error('incomplete');
 await log('evidence',String(matched));
 await sql.begin(async sql=>{
 await sql`insert into pms_private.qbo_live_evidence(kind,ref,data) select kind,ref,data from jsonb_to_recordset(${sql.json(evidence)}::jsonb) as r(kind text,ref text,data jsonb) on conflict(kind,ref) do update set data=excluded.data,checked_at=now()`;
 await sql`insert into pms_private.qbo_live_checks(actor,outcome,matched,differences) values(${actor},'live_read',${matched},${diff})`;
 await sql`update pms_private.qbo_live_notifications set state='test_verified' where realm_id=${realm} and entity_id='16594' and event_type like 'qbo.invoice.%' and state='review' and exists(select 1 from pms_private.qbo_live_log where step='test_roundtrip' and code='16594')`;
 await sql`update pms_private.qbo_live_notifications n set state='checked' where n.state='review' and n.realm_id=${realm} and n.received_at<${cutoff} and exists(select 1 from pms_private.qbo_live_evidence e where e.checked_at=now() and e.ref=n.entity_id and lower(e.kind)=lower(split_part(n.event_type,'.',2)))`;
 });return go(desk()+'?result=live_read');
}
async function runBooks(actor,task){
return await sql.reserve().then(async lock=>{
try{
 const [ok]=await lock`select pg_try_advisory_lock(87543543) as ok`;
 if(!ok.ok)throw Error('busy');
 const [link]=await sql`select l.realm,v.decrypted_secret from pms_private.qbo_live_link l join vault.decrypted_secrets v on v.id=l.secret_id`;
 if(!link)throw Error();
 let t=JSON.parse(link.decrypted_secret);
 if(t.until<Date.now()+90000||!Number.isFinite(t.until)){t=await exchange({grant_type:'refresh_token',refresh_token:t.refresh});await storeLink(link.realm,t,actor);await log("refresh_verified")}
 
 if(typeof task==='object')return await invoiceAction(link.realm,t.access,task);
 if(task!=='sync')throw Error();return await verify(link.realm,t.access,actor);
}finally{try{await lock`select pg_advisory_unlock(87543543)`}finally{lock.release()}}
});
}
Deno.serve(async req=>{
 try{
 const u=new URL(req.url),get=k=>u.searchParams.get(k)||'';
 if(req.method==='POST'&&u.pathname.endsWith('/invoice')){
 const ticket=req.headers.get('x-hhl-invoice')||'';
 if(!/^[a-f0-9]{64}$/.test(ticket))return fail(403);
 const [action]=await sql`delete from pms_private.invoice_actions where ticket=${await hash(ticket)} and created_at>now()-interval '60 seconds' returning *`;
 if(!action)return fail(403);
 return await runBooks(action.actor,action);
 }
 if(req.method==='POST'&&u.pathname.endsWith('/run')){
 const k=req.headers.get('x-hhl-run')||'';
 if(!/^[0-9a-f]{64}$/.test(k))return fail(403);
 const [job]=await sql`delete from pms_private.books_tasks where h=${await hash(k)} and created>now()-interval '2 minutes' returning task`;
 if(!job)return fail(403);
 await runBooks('scheduler',job.task);
 return new Response(null,{status:204});
 }
 if(req.method!=='GET')return fail(405);
 if(!id||!secret)return fail(503);
 try{desk();}catch{return fail(503);}
 if(u.pathname.endsWith('/start')){
 if(!/^[a-f0-9]{64}$/.test(get('ticket')))return fail();
 const [start]=await sql`delete from pms_private.qbo_live_start where ticket_hash=${await hash(get('ticket'))} and started>now()-interval '90 seconds' returning actor,task`;
 if(!start)return fail(403);
 if(start.task==='verify'){
 return await runBooks(start.actor,'sync');
 }
 const state=nonce(), cookie=nonce();
 await sql`insert into pms_private.qbo_live_state(state_hash,cookie_hash,actor) values(${await hash(state)},${await hash(cookie)},${start.actor})`;
 return go('https://appcenter.intuit.com/connect/oauth2?'+new URLSearchParams({client_id:id,scope:'com.intuit.quickbooks.accounting',response_type:'code',redirect_uri:base+'/callback',state}),'__Host-hhlbooks='+cookie+'; Max-Age=600; Secure; HttpOnly; SameSite=Lax; Path=/');
 }
 if(!u.pathname.endsWith('/callback'))return fail(404);
 const cookie=req.headers.get('cookie')?.match(/(?:^|; *)__Host-hhlbooks=([a-f0-9-]{72})(?:;|$)/)?.[1];
 if(!cookie||!get('code')||!get('state'))return fail();
 const [row]=await sql`delete from pms_private.qbo_live_state where state_hash=${await hash(get('state'))} and cookie_hash=${await hash(cookie)} and started>now()-interval '10 minutes' returning actor`;
 if(!row)return fail(403);
 const realm=get('realmId');
 const [source]=await sql`select split_part(invoice_id,':',1) as prefix from pms_private.qbo_invoice_observation where doc='1839' limit 1`;
 if(!/^\d{1,40}$/.test(realm)||atob(source.prefix).split(':')[1]!==realm)return fail(403);
 const tokens=await exchange({grant_type:'authorization_code',code:get('code'),redirect_uri:base+'/callback'});
 await storeLink(realm,tokens,row.actor);
 return await verify(realm,tokens.access,row.actor);
 }catch(e){await log('failure',String(e.code||e.name).slice(0,16)).catch(()=>{});return fail(502)}
});
async function invoiceAction(realm,access,job){
 const root='https://quickbooks.api.intuit.com/v3/company/'+realm+'/';
 const headers={Authorization:'Bearer '+access,Accept:'application/json','Content-Type':'application/json'};
 const get=async path=>request(root+path,{headers});
 const query=async q=>(await get('query?query='+encodeURIComponent(q))).QueryResponse;
 const [d]=await sql`select d.*,d.service_day::text as day,d.due::text as deadline,q.customer_id,q.state,q.reviewed_at,q.invoice_id,u.role from pms_private.desk_drafts d join public.venue_staff_users u on u.email=${job.actor} and u.enabled and u.role in ('manager','owner') left join pms_private.invoice_queue q on d.id=q.draft where d.id=${job.draft}`;
 if(!d||d.invoice_id||['posting','verify'].includes(d.state))return fail(409);
 const decline=async status=>{await sql`insert into pms_private.invoice_queue(draft,state) values(${d.id},${status}) on conflict(draft) do update set state=excluded.state,customer_id=null,matched_name=null,reviewed_at=null where invoice_queue.invoice_id is null`;return new Response(null,{status:204})};
 if(!/^[\w.+-]+@[\w.-]+$/.test(d.email))return decline('email');
 const customers=[];
 for(let i=1;i<=10001;i+=500){const part=(await query("select * from Customer startposition "+i+" maxresults 500")).Customer||[];customers.push(...part.filter(x=>x.PrimaryEmailAddr?.Address?.trim().toLowerCase()===d.email));if(part.length<500)break;if(i===10001)return decline('customer');}
 if(customers.length!==1||customers[0].PrimaryEmailAddr?.Address?.trim().toLowerCase()!==d.email||!customers[0].Active)return decline('customer');
 const client=customers[0];
 if(!/^\d+$/.test(client.Id))return decline('customer');
 const inv=(await query("select * from Invoice where CustomerRef = '"+client.Id+"' maxresults 1000")).Invoice||[];
 if(invoiceConflict(inv,d))return decline('duplicate');
 if(job.action==='review'){
 const items=((await query("select * from Item where Type = 'Service' maxresults 1000")).Item||[]).filter(i=>i.Active&&i.IncomeAccountRef&&i.Taxable===false).map(i=>({id:i.Id,label:i.FullyQualifiedName||i.Name}));
 if(!items.length)return decline('service');
 await sql.begin(async tx=>{
 await tx`insert into pms_private.invoice_items ${tx(items)} on conflict(id) do update set label=excluded.label,checked_at=now()`;
 await tx`insert into pms_private.invoice_queue(draft,state,customer_id,matched_name,reviewed_at) values(${d.id},'ready',${client.Id},${client.DisplayName},now()) on conflict(draft) do update set state='ready',customer_id=excluded.customer_id,matched_name=excluded.matched_name,reviewed_at=now() where invoice_queue.invoice_id is null`;
 });
 return new Response(null,{status:204});
 }
 if(job.action!=='issue'||Deno.env.get('HHL_ENABLE_INVOICE_POSTING')!=='true'||d.state!=='ready'||d.customer_id!==client.Id||!/^\d+$/.test(job.item)||client.CurrencyRef?.value&&client.CurrencyRef.value!=='USD')return fail(403);
 if(d.event_window_id||d.reservation_link_id){
  if(!d.contract_reviewed_at)return decline('verify');
  const linked=d.event_window_id?await sql`select 1 from public.venue_event_windows where id=${d.event_window_id}::uuid and (state='booked' or (state='held' and expires_at>now()))`:
  await sql`select 1 from pms_private.reservation where id=${d.reservation_link_id}::uuid and (state='confirmed' or (state='held' and hold_expires_at>now()))`;
  if(linked.length!==1)return decline('verify');
 }
 const item=(await get('item/'+job.item)).Item;
 if(!item?.Active||item.Taxable!==false||item.Type!=='Service'||!item.IncomeAccountRef)return decline('service');
 const [lock]=await sql`update pms_private.invoice_queue set state='posting',item_id=${job.item},posted_by=${job.actor},updated_at=now() where draft=${d.id} and state='ready' and reviewed_at>now()-interval '15 minutes' and customer_id=${client.Id} returning draft`;
 if(!lock)return fail(409);
 const body={CustomerRef:{value:client.Id},BillEmail:{Address:d.email},EmailStatus:'NotSet',PrintStatus:'NotSet',DueDate:d.deadline,PrivateNote:'Lodge draft '+d.id,Line:[{DetailType:'SalesItemLineDetail',Description:d.description,Amount:Number(d.amount),SalesItemLineDetail:{ServiceDate:d.day,ItemRef:{value:item.Id},UnitPrice:Number(d.amount),Qty:1,TaxCodeRef:{value:'NON'}}}]};
 const posted=(await request(root+'invoice?requestid='+d.id,{method:'POST',headers,body:JSON.stringify(body)})).Invoice;
 const live=(await get('invoice/'+posted.Id)).Invoice;
 const ok=live.CustomerRef.value===client.Id&&live.TotalAmt===Number(d.amount)&&live.Id===posted.Id&&live.DueDate===d.deadline;
 await sql`update pms_private.invoice_queue set invoice_id=${posted.Id},number=${live.DocNumber||null},state=${ok?'issued':'verify'},updated_at=now() where draft=${d.id}`;
 return new Response(null,{status:204});
}