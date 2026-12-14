import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stripePaymentSnapshot,qboInvoiceSnapshot,compareShadowPayment,readStripeSnapshot} from '../src/lib/pms/shadow-payment.mjs';
const charge={id:'ch_test',livemode:false,payment_intent:'pi_test',currency:'usd',paid:true,captured:true,status:'succeeded',amount_captured:10000,amount_refunded:0,disputed:false};
const pi={id:'pi_test',livemode:false,amount_received:10000,amount:10000,currency:'usd',status:'succeeded',latest_charge:charge};
const invoice={Id:'42',TotalAmt:200,Balance:100,CurrencyRef:{value:'USD'},CustomerRef:{value:'guest'},LinkedTxn:[{TxnId:'7',TxnType:'Payment'}]};
const payment={Id:'7',TotalAmt:150,UnappliedAmt:0,CurrencyRef:{value:'USD'},CustomerRef:{value:'guest'},Line:[{Amount:100,LinkedTxn:[{TxnId:'42',TxnType:'Invoice'}]},{Amount:50,LinkedTxn:[{TxnId:'43',TxnType:'Invoice'}]}]};
test('Stripe verifies captured amounts; refund and dispute cannot count as qualifying cash',()=>{
 assert.equal(stripePaymentSnapshot(pi).netPaidCents,10000);
 assert.equal(stripePaymentSnapshot({...pi,latest_charge:{...charge,amount_refunded:2000}}).netPaidCents,8000);
 assert.equal(stripePaymentSnapshot({...pi,latest_charge:{...charge,amount_refunded:2000}}).reversed,true);
 assert.equal(stripePaymentSnapshot({...pi,latest_charge:{...charge,disputed:true}}).disputed,true);
 assert.ok(stripePaymentSnapshot({...pi,livemode:true}).reason);
 assert.ok(stripePaymentSnapshot({...pi,latest_charge:{...charge,amount_captured:20000}}).reason);
});
test('QuickBooks counts only the exact invoice allocation, never total customer payment',()=>{
 assert.equal(qboInvoiceSnapshot(invoice,[payment]).netPaidCents,10000);
 assert.ok(qboInvoiceSnapshot({...invoice,Balance:0},[payment]).reason);
 assert.ok(qboInvoiceSnapshot(invoice,[{...payment,Line:[{Amount:150,LinkedTxn:[{TxnId:'42',TxnType:'Invoice'},{TxnId:'43',TxnType:'Invoice'}]}]}]).reason);
 assert.ok(qboInvoiceSnapshot({...invoice,LinkedTxn:[{TxnId:'7',TxnType:'CreditMemo'}]},[payment]).reason);
 assert.ok(qboInvoiceSnapshot(invoice,[]).reason);
});
test('shadow outcome cannot claim an unlinked payment or approve a refund',()=>{
 const snapshot=stripePaymentSnapshot(pi),identity={provider:'stripe',account:'acct_test'};
 const booking={kind:'cabin',paymentProvider:'stripe',providerAccountId:'acct_test',paymentReference:'pi_test',currency:'USD',requiredCents:10000,state:'held',holdExpiresAt:'2031-01-01T01:00:00Z'};
 const now='2031-01-01T00:00:00Z';
 assert.equal(compareShadowPayment(null,snapshot,identity,now).outcome,'not_linked');
 assert.equal(compareShadowPayment(booking,snapshot,identity,now).outcome,'would_confirm');
 assert.equal(compareShadowPayment(booking,{...snapshot,reversed:true},identity,now).outcome,'review');
});
test('Stripe canonical reads authenticate account and use only GET; live keys never call provider',async()=>{
 let calls=[];const fake=async(url,opts)=>{calls.push(url);assert.equal(opts.method,'GET');return Response.json(url.endsWith('/account')?{id:'acct_test'}:pi);};
 const event={account_id:'acct_test',event_type:'payment_intent.succeeded',entity_id:'pi_test'};
 await assert.rejects(()=>readStripeSnapshot(event,'sk_live_fixture','acct_test',fake));assert.equal(calls.length,0);
 assert.equal((await readStripeSnapshot(event,'rk_test_fixture','acct_test',fake)).netPaidCents,10000);
 assert.equal(calls.length,2);
});
