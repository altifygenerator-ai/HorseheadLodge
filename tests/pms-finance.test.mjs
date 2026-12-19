import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chargeCheck,compareBooks,payoutCheck} from '../src/lib/pms/finance-scan.mjs';
import {readStripeSnapshot} from '../src/lib/pms/shadow-payment.mjs';
const row={amount:500,run:'sandbox',intent:'pi_a',label:'Sandbox',ref:'QA',invoice:'1',payment:'2',receipt:'3',customer:'4'};
const charge={id:'ch_1',payment_intent:row.intent,amount_captured:500,amount_refunded:0,disputed:false,paid:true,captured:true,status:'succeeded',livemode:false,currency:'usd',
 balance_transaction:{id:'txn_1',amount:500,fee:45,net:455,source:'ch_1',currency:'usd'}};
const pi={id:row.intent,amount:500,amount_received:500,currency:'usd',metadata:{horsehead_test_run:row.run},livemode:false,status:'succeeded',latest_charge:charge};
const list=(...data)=>({data,has_more:false});
const d={id:'du_test',charge:charge.id,payment_intent:row.intent,amount:500,currency:'usd',livemode:false,status:'needs_response',balance_transactions:[{net:-2000,source:'du_test',currency:'usd'}]};
const refund={id:'re_1',currency:'usd',amount:200,charge:charge.id,payment_intent:row.intent,status:'succeeded',balance_transaction:{currency:'usd',amount:-200,source:'re_1',fee:0,net:-200}};
const partial={...pi,latest_charge:{...charge,amount_refunded:200}};
test('partial refund after payment keeps gross separate from fee and QuickBooks receipt',()=>{
 const data=chargeCheck(row,partial,list(),list(refund));
 assert.equal(data.gross,500);assert.equal(data.net,255);assert.equal(data.refunded,200);
 const base={CurrencyRef:{value:'USD'},CustomerRef:{value:'4'}};
 const inv={...base,Id:'1',Balance:0,DocNumber:'QA',TotalAmt:5,LinkedTxn:[{TxnType:'Payment',TxnId:'2'}]};
 const pay={...base,Id:'2',PaymentRefNum:'QA',UnappliedAmt:0,TotalAmt:5,Line:[{Amount:5,LinkedTxn:[{TxnType:'Invoice',TxnId:'1'}]}]};
 const receipt={...base,Id:'3',DocNumber:'QAR',TotalAmt:2};
 assert.match(compareBooks(row,data,inv,[pay],receipt).books,/agree/);
 assert.equal(compareBooks(row,data,inv,[pay],{...receipt,TotalAmt:3}).status,'Accounting difference');
 assert.throws(()=>compareBooks(row,data,inv,[pay],{...receipt,CustomerRef:{value:'7'}}));
});
test('duplicate refunds, incomplete pages, wrong account mode and unrelated intents fail closed',()=>{
 assert.throws(()=>chargeCheck(row,partial,list(),list(refund,refund)));
 assert.throws(()=>chargeCheck(row,partial,list(),{has_more:true,data:[refund]}));
 assert.throws(()=>chargeCheck(row,{...pi,livemode:true},list(),list()));
 assert.throws(()=>chargeCheck(row,pi,list({...d,payment_intent:'pi_b'}),list()));
 assert.equal(chargeCheck(row,partial,list(),list()).net,null);
});
test('sandbox dispute debits and reinstatement are additive and separate from processing fee',()=>{
 const result=chargeCheck(row,pi,list(d),list());
 assert.equal(result.impact,-2000);assert.equal(result.net,455);
 for(const status of ['won','lost','under_review']){
  const after={...d,status,balance_transactions:[...d.balance_transactions,...(status==='won'?[{...d.balance_transactions[0],net:2000}]:[])]};
  const data=chargeCheck(row,pi,list(after),list());
  assert.equal(data.impact,status==='won'?0:-2000);assert.equal(data.dispute,status);
 }
});
test('manual shadow review resolves du_ disputes through their actual payment',async()=>{
 const r=await readStripeSnapshot({entity_id:'du_test',account_id:'acct_a',event_type:'charge.dispute.created'},'sk_test_a','acct_a',async url=>
  Response.json(url.endsWith('/account')?{id:'acct_a'}:url.endsWith('/du_test')?d:{...pi,latest_charge:{...charge,disputed:true}}));
 assert.equal(r.reference,pi.id);assert.equal(r.disputed,true);
});
const payout={id:'po_1',amount:255,automatic:true,livemode:false,status:'paid',arrival_date:1797272311,currency:'usd'};
test('automatic payout matches exact signed transaction totals and identifiers, manual stays unallocated',()=>{
 const items=list(charge.balance_transaction,{...refund.balance_transaction,id:'txn_2'});
 const charges=[{transaction:'txn_1'}];
 assert.match(payoutCheck(payout,items,charges).match,/1 tracked/);
 assert.match(payoutCheck({...payout,automatic:false},items,charges).match,/Manual/);
 assert.match(payoutCheck({...payout,amount:256},items,charges).status,/review/);
 assert.match(payoutCheck({...payout,status:'failed'},items,charges).status,/review/);
 assert.match(payoutCheck(payout,{...items,has_more:true},charges).status,/pending/);
 assert.throws(()=>payoutCheck(payout,list(items.data[0],items.data[0]),charges));
 assert.throws(()=>payoutCheck({...payout,livemode:true},items,charges));
});
test('a won dispute with a retained fee still needs attention',()=>{
 const r=chargeCheck(row,pi,list({...d,status:'won',balance_transactions:[...d.balance_transactions,{net:500,currency:'usd',source:d.id}]}),list());
 assert.equal(r.impact,-1500);assert.match(r.status,/review/);
});
test('failed payout remains an exception even when detail is incomplete',()=>{
 assert.match(payoutCheck({...payout,status:'failed'},null,[]).status,/requires review/);
});
test('exclude only the verified balancing debit and retain earlier manual payouts',()=>{
 const p={...payout,amount:2297,balance_transaction:'txn_self'};
 const debit={type:'payout',id:'txn_self',source:p.id,net:-2297,currency:'usd'};
 const manual={...debit,id:'txn_manual',source:'po_manual',net:-100};
 const sale={type:'charge',id:'txn_sale',source:'ch_sale',net:2397,currency:'usd'};
 const batch=payoutCheck(p,list(debit,manual,sale),[{transaction:sale.id}]);
 assert.equal(batch.batch,2297);assert.match(batch.match,/1 tracked/);
 assert.throws(()=>payoutCheck(p,list({...debit,net:-2000},sale),[]));
 assert.throws(()=>payoutCheck(p,list({...debit,source:'po_other'},sale),[]));
 assert.match(payoutCheck(p,list(debit,sale),[]).match,/differs/);
});
