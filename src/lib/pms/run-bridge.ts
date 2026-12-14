import {database} from '@/lib/venue/db';
import {verifySandboxCheckout} from './sandbox-checkout-server';
import {checkoutConfig,validRunId,readTestFee} from './sandbox-checkout.mjs';
import {qboConfig,bridgeRequest} from './qbo-sandbox';
import {qboInvoiceSnapshot} from './shadow-payment.mjs';

// Fixed, isolated owner-run test. Never creates a reservation or a real customer.
export async function runBridge(email:string,run:string){
 const cfg=checkoutConfig(process.env),qbo=qboConfig();
 if(!cfg||!qbo||!validRunId(run)||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')return 'disabled';
 const sql=database(),realm=qbo.realm;
 await verifySandboxCheckout(email,run);
 const r=await sql.begin(async tx=>{
 const [row]=await tx`select payment_intent_id as pi from pms_private.sandbox_checkout_run
  where id=${run} and staff_email=${email} and account_id=${cfg.account} and outcome='verified' and amount_cents=100 and refund_started_at is null for update`;
 if(row?.pi)await tx`insert into pms_private.sandbox_bridge(run_id,account_id,intent_id,realm_id) values(${run},${cfg.account},${row.pi},${realm}) on conflict do nothing`;
 return row;
 });
 if(!r?.pi)return 'receipt_required';
 const fee=await readTestFee(cfg,r.pi,run);
 const [b]=await sql`update pms_private.sandbox_bridge set lease_until=now()+interval '3 minutes'
  where run_id=${run} and account_id=${cfg.account} and intent_id=${r.pi} and realm_id=${realm}
  and (lease_until is null or lease_until<now()) returning *`;
 if(!b)return 'bridge_busy';
 const name='Horsehead QA '+run,ref='HH'+run.replaceAll('-','').slice(0,16);
 let state='bridge_review';
 try{
  // Only retry uncertain writes inside a bounded window, with the same request ID.
  if(!b.payment_id&&Date.now()-Number(b.started_at)>3600000)return state;
  const customer=b.customer_id?await bridgeRequest(realm,'Customer',b.customer_id):
   await bridgeRequest(realm,'Customer','hh-customer-'+run,{DisplayName:name});
  if(customer.DisplayName!==name)return state;
  if(!b.customer_id)await sql`update pms_private.sandbox_bridge set customer_id=${customer.Id} where run_id=${run}`;
  let invoice;
  if(b.invoice_id)invoice=await bridgeRequest(realm,'Invoice',b.invoice_id);
  else{
   const item=await bridgeRequest(realm,'Item','1');
   if(item.Type!=='Service'||!item.Active)return state;
   invoice=await bridgeRequest(realm,'Invoice','hh-invoice-'+run,{CustomerRef:{value:customer.Id},DocNumber:ref,
    PrivateNote:name,Line:[{Amount:1,Description:'Sandbox test only - no booking',DetailType:'SalesItemLineDetail',
      SalesItemLineDetail:{ItemRef:{value:item.Id},Qty:1,UnitPrice:1,TaxCodeRef:{value:'NON'}}}]});
   await sql`update pms_private.sandbox_bridge set invoice_id=${invoice.Id} where run_id=${run}`;
  }
  if(invoice.DocNumber!==ref||invoice.CustomerRef?.value!==customer.Id||invoice.CurrencyRef?.value!=='USD'||invoice.TotalAmt!==1)return state;
  let paymentId=b.payment_id;
  if(!paymentId){
   if(invoice.Balance===1&&!invoice.LinkedTxn?.length){
    const payment=await bridgeRequest(realm,'Payment','hh-payment-'+run,{CustomerRef:{value:customer.Id},TotalAmt:1,
     PaymentRefNum:ref,PrivateNote:name,Line:[{Amount:1,LinkedTxn:[{TxnId:invoice.Id,TxnType:'Invoice'}]}]});
    paymentId=payment.Id;
   }else if(invoice.Balance===0&&invoice.LinkedTxn?.length===1&&invoice.LinkedTxn[0].TxnType==='Payment'){
    paymentId=invoice.LinkedTxn[0].TxnId;
   }else return state;
  }
  const [paid,payment]=await Promise.all([bridgeRequest(realm,'Invoice',invoice.Id),bridgeRequest(realm,'Payment',paymentId)]);
  const result=qboInvoiceSnapshot(paid,[payment]);
  if(paid.DocNumber!==ref||paid.CustomerRef?.value!==customer.Id||paid.TotalAmt!==1||paid.Balance!==0||
    payment.PaymentRefNum!==ref||payment.TotalAmt!==1||payment.UnappliedAmt!==0||result.reason||result.netPaidCents!==100)return state;
  await sql`update pms_private.sandbox_bridge set payment_id=${payment.Id},fee_cents=coalesce(${fee},fee_cents) where run_id=${run}`;
  state='bridge_reconciled';
 }catch(e){
  if(e instanceof Error&&/^qbo_(item|customer|invoice|payment)_[45]\d{2}$/.test(e.message))state=e.message;
 }finally{
  await sql`update pms_private.sandbox_bridge set state=${state},checked_at=now(),lease_until=null where run_id=${run}`;
 }
 return state;
}

// Independent QuickBooks-only fixture. Never book the Stripe receipt again.
export async function runSplit(email:string,run:string){
 const cfg=qboConfig(),stripe=checkoutConfig(process.env);
 if(!cfg||!stripe||!validRunId(run)||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')return 'disabled';
 const sql=database(),realm=cfg.realm;
 const [b]=await sql`update pms_private.sandbox_bridge b set lease_until=now()+interval '3 minutes',split_started_at=coalesce(split_started_at,now())
  from pms_private.sandbox_checkout_run r where b.run_id=r.id and r.id=${run} and r.staff_email=${email}
  and b.account_id=${stripe.account} and b.realm_id=${realm} and b.state='bridge_reconciled'
  and (b.lease_until is null or b.lease_until<now()) returning b.*`;
 if(!b)return 'bridge_busy';
 try{
  if(!b.split_final&&Date.now()-Number(b.split_started_at)>3600000)return 'bridge_review';
  const customer=await bridgeRequest(realm,'Customer',b.customer_id);
  const ref='SP'+run.replaceAll('-','').slice(0,16);
  if(customer.DisplayName!=='Horsehead QA '+run)return 'bridge_review';
  let invoiceId=b.split_invoice;
  if(!invoiceId){
   const item=await bridgeRequest(realm,'Item','1');
   if(item.Type!=='Service'||!item.Active)return 'bridge_review';
   const invoice=await bridgeRequest(realm,'Invoice','hh-split-'+run,{CustomerRef:{value:customer.Id},DocNumber:ref,
    PrivateNote:'Separate split payment QA, no Stripe receipt',Line:[{Amount:10,Description:'Sandbox only',DetailType:'SalesItemLineDetail',
     SalesItemLineDetail:{ItemRef:{value:item.Id},Qty:1,UnitPrice:10,TaxCodeRef:{value:'NON'}}}]});
   invoiceId=invoice.Id;
   await sql`update pms_private.sandbox_bridge set split_invoice=${invoiceId} where run_id=${run}`;
  }
  const payments=[];
  for(const [index,amount] of [4,6].entries()){
   const before=await bridgeRequest(realm,'Invoice',invoiceId);
   if(before.DocNumber!==ref||before.TotalAmt!==10||before.CurrencyRef?.value!=='USD'||before.CustomerRef?.value!==customer.Id)return 'bridge_review';
   let key=index?b.split_final:b.split_deposit;
   const label=index?'final':'deposit';
   if(!key){
    const snapshot=qboInvoiceSnapshot(before,payments);
    if(snapshot.reason||snapshot.netPaidCents!==(index?400:0))return 'bridge_review';
    const created=await bridgeRequest(realm,'Payment','hh-'+label+'-'+run,{CustomerRef:{value:customer.Id},TotalAmt:amount,
     PaymentRefNum:ref+index,Line:[{Amount:amount,LinkedTxn:[{TxnId:invoiceId,TxnType:'Invoice'}]}]});
    key=created.Id;
    if(index)await sql`update pms_private.sandbox_bridge set split_final=${key} where run_id=${run}`;
    else await sql`update pms_private.sandbox_bridge set split_deposit=${key} where run_id=${run}`;
   }
   const payment=await bridgeRequest(realm,'Payment',key);
   if(payment.PaymentRefNum!==ref+index||payment.TotalAmt!==amount||payment.UnappliedAmt!==0)return 'bridge_review';
   payments.push(payment);
   if(!index&&b.split_final)continue;
   const after=await bridgeRequest(realm,'Invoice',invoiceId);
   const state=qboInvoiceSnapshot(after,payments);
   if(state.reason||state.netPaidCents!==(index?1000:400)||after.Balance!==(index?0:6))return 'bridge_review';
  }
  await sql`update pms_private.sandbox_bridge set split_verified_at=now() where run_id=${run}`;
  return 'split_verified';
 }finally{await sql`update pms_private.sandbox_bridge set lease_until=null where run_id=${run}`;}
}
