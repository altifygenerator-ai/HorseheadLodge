import {test} from 'node:test';
import assert from 'node:assert/strict';
import {previewAllocation} from '../src/lib/pms/bridge-preview.mjs';
function fixture(){
 const CurrencyRef={value:'USD'},CustomerRef={value:'42'};
 const mapping={booking:'stay1',account:'acct_test',realm:'123',customer:'42',stripeCustomer:'cus_test',invoice:'9',intent:'pi_1',invoiceCents:20000,installmentCents:10000};
 const charge={id:'ch_1',livemode:false,payment_intent:'pi_1',currency:'usd',paid:true,captured:true,status:'succeeded',amount_captured:10000,amount_refunded:0,disputed:false,balance_transaction:'txn_1'};
 return {mapping,account:mapping.account,realm:mapping.realm,recorded:[],
  intent:{id:'pi_1',customer:'cus_test',livemode:false,amount_received:10000,amount:10000,currency:'usd',status:'succeeded',latest_charge:charge},
  invoice:{Id:'9',CurrencyRef,CustomerRef,TotalAmt:200,Balance:200,LinkedTxn:[]},payments:[],
  balanceTransaction:{id:'txn_1',source:'ch_1',currency:'usd',amount:10000,fee:320,net:9680}};
}
test('gross deposit and fee are separate, payout stays unknown',()=>{
 const a=fixture(),r=previewAllocation(a);
 assert.equal(r.outcome,'proposed_only');assert.equal(r.remainingCents,10000);
 assert.equal(r.appliedCents,10000);assert.equal(r.feeCents,320);assert.equal(r.netCents,9680);
 assert.equal(r.settlement,'unverified');
 delete a.balanceTransaction;assert.equal(previewAllocation(a).netCents,null);
});
test('final installment and duplicate payment use explicit history',()=>{
 const a=fixture(),{key}=previewAllocation(a);
 a.invoice.Balance=100;
 a.invoice.LinkedTxn=[{TxnType:'Payment',TxnId:'33'}];
 a.payments=[{Id:'33',CurrencyRef:a.invoice.CurrencyRef,CustomerRef:a.invoice.CustomerRef,TotalAmt:100,UnappliedAmt:0,
  Line:[{Amount:100,LinkedTxn:[{TxnType:'Invoice',TxnId:'9'}]}]}];
 assert.equal(previewAllocation(a).reason,'unmatched_existing_payment');
 a.recorded=[{key:'prior',booking:'stay1',realm:'123',invoice:'9',payment:'33'}];
 assert.equal(previewAllocation(a).remainingCents,0);
 a.recorded=[{key,booking:'stay1',realm:'123',invoice:'9',payment:'33'}];
 assert.equal(previewAllocation(a).outcome,'already_recorded');
 a.recorded[0].invoice='other';assert.equal(previewAllocation(a).outcome,'review');
 a.recorded[0].invoice='9';a.recorded[0].key='prior';a.payments[0].TotalAmt=a.payments[0].Line[0].Amount=150;a.invoice.Balance=50;
 assert.equal(previewAllocation(a).reason,'overpayment');
});
test('reject mismatched parties, live money, fees, disputes and refunds',()=>{
 for(const change of [a=>a.intent.livemode=true,a=>a.intent.customer='other',a=>a.realm='2',a=>a.account='acct_other',
  a=>a.mapping.customer='3',a=>a.balanceTransaction.fee=500,a=>a.intent.latest_charge.amount_refunded=1,
  a=>a.intent.latest_charge.disputed=true,a=>a.intent.status='processing',a=>a.mapping.installmentCents=1]){
  const a=fixture();change(a);assert.equal(previewAllocation(a).outcome,'review');
 }
});
