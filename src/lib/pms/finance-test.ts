import {database} from '@/lib/venue/db';
import {checkoutConfig,stripeRequest,verifyAccount} from './sandbox-checkout.mjs';
import {bridgeRequest,qboConfig} from './qbo-sandbox';
import {qboInvoiceSnapshot,stripePaymentSnapshot} from './shadow-payment.mjs';

export async function runFinanceTest(kind:string,email:string){
 const c=checkoutConfig(process.env),q=qboConfig();
 if(!c||!q||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')return 'disabled';
 const sql=database(),realm=q.realm,account=c.account;
 await verifyAccount(c,fetch);
 const [b]=await sql`select b.customer_id,b.run_id from pms_private.sandbox_bridge b join pms_private.sandbox_checkout_run r on b.run_id=r.id
 where r.staff_email=${email} and b.account_id=${account} and realm_id=${realm} and b.state='bridge_reconciled' order by started_at limit 1`;
 if(!b)return 'finance_review';
 const customer=await bridgeRequest(realm,'Customer',b.customer_id);
 if(customer.DisplayName!=='Horsehead QA '+b.run_id)return 'finance_review';
 if(kind==='setup'){
  const cfg={account,realm,key:c.key,clientId:q.clientId,clientSecret:q.clientSecret,cipher:q.key};
  await sql`select pms_private.install_sandbox_reader(${sql.json(cfg)})`;
  return 'reader_ready';
 }
 if(!['partial','dispute','payout'].includes(kind))return 'disabled';
 await sql`insert into pms_private.finance_test(kind,account,realm,customer) values(${kind},${account},${realm},${customer.Id}) on conflict do nothing`;
 const [t]=await sql`update pms_private.finance_test set busy_until=now()+interval '3 minutes' where kind=${kind} and account=${account} and realm=${realm}
 and customer=${customer.Id} and (busy_until is null or busy_until<now()) and started>now()-interval '1 hour' returning *`;
 if(!t)return 'finance_review';
 try{
 const run=t.run,ref='QA'+run.replaceAll('-','').slice(0,16),amount=kind==='payout'?2500:500;
 const post=(path:string,values:Record<string,string>)=>stripeRequest(c,path,'POST',fetch,new URLSearchParams({...values,'metadata[horsehead_test_run]':run}),'hh-'+path+'-'+run);
 const get=(path:string)=>stripeRequest(c,path,'GET',fetch,undefined,undefined);
 if(!t.intent){
  const pi=await post('payment_intents',{amount:String(amount),currency:'usd',confirm:'true','payment_method_types[0]':'card',
   payment_method:kind==='dispute'?'pm_card_createDispute':kind==='payout'?'pm_card_bypassPending':'pm_card_visa',description:'Horsehead sandbox only '+kind});
  if(pi.livemode!==false||pi.metadata?.horsehead_test_run!==run||!/^pi_\w+$/.test(pi.id))return 'finance_review';
  t.intent=pi.id;
  await sql`update pms_private.finance_test set intent=${pi.id} where kind=${kind}`;
 }
 const pi=await get('payment_intents/'+t.intent+'?expand[]=latest_charge');
 const snap=stripePaymentSnapshot(pi);
 if(pi.id!==t.intent||pi.metadata?.horsehead_test_run!==run||snap.reason||pi.amount!==amount||pi.status!=='succeeded')return 'finance_review';
 if(kind==='dispute')return 'test_submitted';
 if(snap.disputed)return 'finance_review';
 if(kind==='payout'){
  if(snap.reversed)return 'finance_review';
  const po=t.payout?await get('payouts/'+t.payout):await post('payouts',{currency:'usd',amount:'100',description:'Horsehead sandbox payout test'});
  if(!/^po_\w+$/.test(po.id)||po.livemode!==false||po.amount!==100||po.currency!=='usd'||po.metadata?.horsehead_test_run!==run)return 'finance_review';
  await sql`update pms_private.finance_test set payout=${po.id} where kind=${kind}`;
  return 'test_submitted';
 }
 const item=await bridgeRequest(realm,'Item','1'),bank=await bridgeRequest(realm,'Account','1');
 if(item.Type!=='Service'||!item.Active||bank.AccountType!=='Bank'||!bank.Active)return 'finance_review';
 const line=(amt:number)=>[{Amount:amt,Description:'Horsehead sandbox QA only',DetailType:'SalesItemLineDetail',SalesItemLineDetail:{ItemRef:{value:item.Id},Qty:1,UnitPrice:amt,TaxCodeRef:{value:'NON'}}}];
 const common={CustomerRef:{value:t.customer},PrivateNote:'Horsehead sandbox '+run};
 const invoice=t.invoice?await bridgeRequest(realm,'Invoice',t.invoice):await bridgeRequest(realm,'Invoice','hh-partial-'+run,{...common,DocNumber:ref,Line:line(5)});
 if(invoice.TotalAmt!==5||invoice.DocNumber!==ref||invoice.CustomerRef?.value!==t.customer||invoice.CurrencyRef?.value!=='USD')return 'finance_review';
 await sql`update pms_private.finance_test set invoice=${invoice.Id} where kind=${kind}`;
 if(!t.payment&&invoice.Balance!==5)return 'finance_review';
 const payment=t.payment?await bridgeRequest(realm,'Payment',t.payment):await bridgeRequest(realm,'Payment','hh-paid-'+run,{...common,PaymentRefNum:ref,TotalAmt:5,Line:[{Amount:5,LinkedTxn:[{TxnId:invoice.Id,TxnType:'Invoice'}]}]});
 const paid=await bridgeRequest(realm,'Invoice',invoice.Id);
 if(qboInvoiceSnapshot(paid,[payment]).netPaidCents!==500||payment.TotalAmt!==5||payment.UnappliedAmt!==0||payment.PaymentRefNum!==ref||paid.Balance!==0)return 'finance_review';
 await sql`update pms_private.finance_test set payment=${payment.Id} where kind=${kind}`;
 if(!t.refund&&snap.reversed)return 'finance_review';
 const refund=t.refund?await get('refunds/'+t.refund):await post('refunds',{amount:'200',payment_intent:t.intent});
 if(!/^re_\w+$/.test(refund.id)||refund.payment_intent!==t.intent||refund.metadata?.horsehead_test_run!==run||refund.currency!=='usd'||refund.amount!==200)return 'finance_review';
 await sql`update pms_private.finance_test set refund=${refund.id} where kind=${kind}`;
 const after=await get('payment_intents/'+t.intent+'?expand[]=latest_charge');
 if(refund.status!=='succeeded'||after.id!==pi.id||after.latest_charge?.id!==refund.charge||after.latest_charge.disputed||stripePaymentSnapshot(after).netPaidCents!==300)return 'finance_review';
 const receipt=t.receipt?await bridgeRequest(realm,'RefundReceipt',t.receipt):await bridgeRequest(realm,'RefundReceipt','hh-credit-'+run,{...common,DocNumber:ref+'R',DepositToAccountRef:{value:bank.Id},Line:line(2)});
 if(receipt.CustomerRef?.value!==t.customer||receipt.TotalAmt!==2||receipt.DocNumber!==ref+'R')return 'finance_review';
 await sql`update pms_private.finance_test set receipt=${receipt.Id} where kind=${kind}`;
 return 'test_submitted';
 }finally{await sql`update pms_private.finance_test set busy_until=null where kind=${kind}`;}
}
