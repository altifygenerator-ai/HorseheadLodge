import postgres from 'npm:postgres@3.4.7';
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import {sealTokens,openTokens,validateTokenResponse} from '../../../src/lib/pms/sandbox-provider.mjs';
import {chargeCheck,compareBooks,payoutCheck} from '../../../src/lib/pms/finance-scan.mjs';
import {qboInvoiceSnapshot} from '../../../src/lib/pms/shadow-payment.mjs';
const sql=postgres(Deno.env.get('SUPABASE_DB_URL'),{max:1,prepare:false,idle_timeout:5,connect_timeout:4});
const reply=status=>new Response(null,{status});
async function request(url,headers,body){
 const res=await fetch(url,{method:body?'POST':'GET',headers,body,redirect:'error',signal:AbortSignal.timeout(7000)});
 if(!res.ok)throw Error('provider_'+res.status);
 return res.json();
}
async function token(c){
 return sql.begin(async tx=>{
  const [row]=await tx`select * from pms_private.qbo_sandbox_connection where realm_id=${c.realm} for update`;
  if(!row||+row.refresh_expires_at<=Date.now())throw Error('oauth');
  let value=openTokens(row.token_ciphertext,c.cipher,c.realm);
  if(+row.access_expires_at<Date.now()+120000){
   value=validateTokenResponse(await request('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer',
    {Authorization:'Basic '+Buffer.from(c.clientId+':'+c.clientSecret).toString('base64'),Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
    new URLSearchParams({grant_type:'refresh_token',refresh_token:value.refresh_token})));
   await tx`update pms_private.qbo_sandbox_connection set token_ciphertext=${sealTokens(value,c.cipher,c.realm)},updated_at=now(),
     access_expires_at=now()+${value.expires_in}*interval '1 second',refresh_expires_at=now()+${value.x_refresh_token_expires_in}*interval '1 second' where realm_id=${c.realm}`;
  }
  return value.access_token;
 });
}
async function save(key,data){
 await sql`insert into pms_private.finance_check(key,data,attempted_at,checked_at) values(${key},${sql.json(data)},now(),now())
 on conflict(key) do update set data=excluded.data,attempted_at=now(),checked_at=now(),failure=null`;
}
async function failed(key,e){
 const code=/^(provider_[0-9]{3}|identity_or_amount_review|oauth)$/.test(e?.message)?e.message:'read_failed';
 await sql`insert into pms_private.finance_check(key,attempted_at,failure) values(${key},now(),${code})
 on conflict(key) do update set attempted_at=now(),failure=excluded.failure`;
}
async function scan(c){
 if(!/^(sk|rk)_test_/.test(c.key)||!/^\d+$/.test(c.realm))throw Error('invalid');
 const stripe=path=>request('https://api.stripe.com/v1/'+path,{Authorization:'Bearer '+c.key,'Stripe-Version':'2022-11-15'});
 if((await stripe('account')).id!==c.account)throw Error('account');
 let auth;
 const books=async(type,id)=>{
  if(!/^\d+$/.test(id))throw Error('invalid');
  auth??=await token(c);
  const v=await request('https://sandbox-quickbooks.api.intuit.com/v3/company/'+c.realm+'/'+type.toLowerCase()+'/'+id,{Authorization:'Bearer '+auth,Accept:'application/json'});
  if(v[type]?.Id!==id)throw Error('invalid');return v[type];
 };
 const rows=await sql`select r.id as run, r.payment_intent_id intent,r.amount_cents amount,r.refund_id refund,r.session_id,r.refund_verified_at,b.customer_id customer,b.invoice_id invoice,b.payment_id payment,
 b.split_invoice,b.split_deposit,b.split_final from pms_private.sandbox_checkout_run r left join pms_private.sandbox_bridge b on b.run_id=r.id and b.realm_id=${c.realm}
 where r.account_id=${c.account} and r.payment_intent_id is not null order by r.created_at desc limit 21`;
 if(rows.length>20)throw Error('limit');
 for(const r of rows){r.label=r.invoice?'Stripe checkout with invoice':'Stripe checkout';r.ref='HH'+r.run.replaceAll('-','').slice(0,16);}
 const tests=await sql`select * from pms_private.finance_test where account=${c.account} and realm=${c.realm} and intent is not null`;
 for(const r of tests)rows.push({...r,amount:r.kind==='payout'?2500:500,ref:'QA'+r.run.replaceAll('-','').slice(0,16),label:{partial:'Partial refund',payout:'Available balance test',dispute:'Disputed charge'}[r.kind]});
 const charges=[];let errors=0;
 async function check(key,fn){
  try{await save(key,await fn());}catch(e){errors++;await failed(key,e);}
 }
 for(const r of rows){
  await check('charge-'+r.run,async()=>{
   if(!/^pi_\w+$/.test(r.intent))throw Error('invalid');
   const [pi,ds,rs]=await Promise.all([stripe('payment_intents/'+r.intent+'?expand[]=latest_charge.balance_transaction'),
    stripe('disputes?payment_intent='+r.intent),stripe('refunds?payment_intent='+r.intent+'&expand[]=data.balance_transaction')]);
   const data=chargeCheck(r,pi,ds,rs);charges.push(data);
   if(r.invoice){
    if(!r.payment)throw Error('invalid');
    compareBooks(r,data,await books('Invoice',r.invoice),[await books('Payment',r.payment)],r.receipt?await books('RefundReceipt',r.receipt):null);
   }
   // Keep delivery coverage separate from provider accounting. Late and duplicate
   // events cannot change the amounts read from either provider.
   const expected=[['stripe',c.account,'payment_intent.succeeded',pi.id]];
   if(data.refunded)expected.push(['stripe',c.account,'charge.refunded',pi.latest_charge.id]);
   if(data.dispute){
    expected.push(['stripe',c.account,'charge.dispute.created',ds.data[0].id]);
    if(['won','lost'].includes(data.dispute))expected.push(['stripe',c.account,'charge.dispute.closed',ds.data[0].id]);
   }
   for(const [type,id] of [['invoice',r.invoice],['payment',r.payment],['refundreceipt',r.receipt]]){
    if(id)expected.push(['quickbooks',c.realm,'qbo.'+type+'.create.v1',id]);
   }
   const [receipt]=await sql`select count(*)::int n from jsonb_array_elements(${sql.json(expected)}::jsonb) e
    where exists(select 1 from pms_private.webhook_inbox i where i.provider=e->>0 and i.account_id=e->>1
     and replace(lower(i.event_type),'.created.v1','.create.v1')=e->>2 and i.entity_id=e->>3)`;
   data.delivery='Signed notifications matched '+receipt.n+' of '+expected.length+(receipt.n<expected.length?' · Review missing deliveries':'');
   // A late success for a fully refunded QA checkout never reinstates a paid state.
   if(r.session_id&&r.refund_verified_at&&data.refunded===data.gross&&data.status==='Full refund verified'){
    await sql`with delayed as (
     update pms_private.webhook_inbox set state='review'
     where provider='stripe' and account_id=${c.account} and state='pending'
      and ((event_type='checkout.session.completed' and entity_id=${r.session_id})
        or (event_type='payment_intent.succeeded' and entity_id=${r.intent}))
      and not exists(select 1 from pms_private.payment_reference where provider='stripe' and provider_account_id=${c.account} and reference=${r.intent})
     returning provider,account_id,event_id)
     insert into pms_private.shadow_payment_review(provider,account_id,event_id,payment_reference,currency,verified_cents,outcome,reason)
     select provider,account_id,event_id,${r.intent},'USD',0,'review','late_success_after_full_refund' from delayed`;
   }
   return data;
  });
  if(r.split_invoice)await check('split-'+r.run,async()=>{
   const inv=await books('Invoice',r.split_invoice);
   const snap=qboInvoiceSnapshot(inv,[await books('Payment',r.split_deposit),await books('Payment',r.split_final)]);
   if(inv.CustomerRef?.value!==r.customer||inv.TotalAmt!==10||inv.Balance!==0||snap.reason||snap.netPaidCents!==1000)throw Error('identity_or_amount_review');
   return {label:'QuickBooks deposit and final payment',status:'$10 paid · $0 outstanding'};
  });
 }
 await check('payouts',async()=>{
  const page=await stripe('payouts?limit=100');
  if(!Array.isArray(page.data)||page.has_more)throw Error('limit');
  for(const t of tests)if(t.payout&&!page.data.some(p=>p.id===t.payout))throw Error('missing');
  for(const p of page.data){
   if(!/^po_\w+$/.test(p.id))throw Error('invalid');
   await check('payout-'+p.id,async()=>payoutCheck(p,p.automatic?await stripe('balance_transactions?limit=100&payout='+p.id):null,charges));
  }
  return {label:'Payout history',status:page.data.length+' sandbox payout(s)'};
 });
 return {status:errors?errors+' checks need review':'Scan complete',errors};
}
Deno.serve(async req=>{
 if(req.method!=='POST')return reply(405);
 const sig=req.headers.get('x-reader')??'';
 if(!/^[0-9a-f]{64}$/.test(sig))return reply(401);
 try{
  const hash=createHash('sha256').update(sig).digest();
  const [valid]=await sql`delete from pms_private.finance_trigger where fingerprint=${hash} and expires_at>now() returning true as ok`;
  if(!valid)return reply(401);
  const [lease]=await sql`update pms_private.finance_check set lease_until=now()+interval '4 minutes',attempted_at=now() where key='worker' and (lease_until is null or lease_until<now()) returning key`;
  if(!lease)return reply(409);
  try{
   const [row]=await sql`select decrypted_secret as value from vault.decrypted_secrets where name='hh_finance_read_v1'`;
   const result=await scan(JSON.parse(row.value));
   await save('worker',result);return reply(200);
  }catch(e){await failed('worker',e);return reply(503);}
  finally{await sql`update pms_private.finance_check set lease_until=null where key='worker'`;}
 }catch{return reply(503);}
});
