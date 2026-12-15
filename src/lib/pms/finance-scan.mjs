import {stripePaymentSnapshot,qboInvoiceSnapshot} from './shadow-payment.mjs';
const requireMatch=ok=>{if(!ok)throw Error('identity_or_amount_review');};
const cents=n=>Number.isSafeInteger(n);
export function chargeCheck(row,pi,disputes,refunds){
 const snap=stripePaymentSnapshot(pi),ch=pi.latest_charge;
 requireMatch(!snap.reason&&pi.id===row.intent&&pi.status==='succeeded'&&pi.amount===row.amount&&pi.metadata?.horsehead_test_run===row.run);
 const tx=ch.balance_transaction;
 if(tx)requireMatch(/^txn_\w+$/.test(tx.id)&&tx.source===ch.id&&tx.currency==='usd'&&tx.amount===pi.amount&&cents(tx.fee)&&tx.fee>=0&&tx.net===tx.amount-tx.fee);
 const result={label:row.label,gross:pi.amount,fee:tx?.fee??null,net:tx?tx.net:null,refunded:ch.amount_refunded,
  status:tx?'Payment verified':'Fee pending',balance:tx?.status??'unknown',transaction:tx?.id??null};
 requireMatch(!refunds.has_more&&Array.isArray(refunds.data)&&new Set(refunds.data.map(r=>r.id)).size===refunds.data.length);
 let total=0,pending=false;
 for(const r of refunds.data){
  requireMatch(/^re_\w+$/.test(r.id)&&r.charge===ch.id&&r.payment_intent===pi.id&&r.currency==='usd'&&cents(r.amount)&&r.amount>0);
  if(r.status!=='succeeded'){pending=true;continue;}
  total+=r.amount;
  const bt=r.balance_transaction;
  if(bt){
   requireMatch(bt.source===r.id&&bt.currency==='usd'&&bt.amount===-r.amount&&cents(bt.fee)&&bt.net===bt.amount-bt.fee);
   if(result.net!==null){result.net+=bt.net;result.fee+=bt.fee;}
  }else{result.net=null;result.fee=null;}
 }
 if(row.refund)requireMatch(refunds.data.some(r=>r.id===row.refund&&r.status==='succeeded'));
 if(total!==ch.amount_refunded||pending){result.status='Refund needs review';result.net=null;result.fee=null;}
 else if(total)result.status=total===pi.amount?'Full refund verified':'Partial refund verified';
 requireMatch(!disputes.has_more&&Array.isArray(disputes.data)&&disputes.data.length<=1);
 const d=disputes.data[0];
 if(d){
  requireMatch(/^(du|dp)_\w+$/.test(d.id)&&d.livemode===false&&d.charge===ch.id&&d.payment_intent===pi.id&&d.currency==='usd'&&cents(d.amount)&&d.amount>0&&/^[a-z_]+$/.test(d.status));
  result.dispute=d.status;result.due=cents(d.evidence_details?.due_by)?new Date(d.evidence_details.due_by*1000).toISOString().slice(0,10):null;result.disputedAmount=d.amount;
  result.impact=d.balance_transactions?.length?d.balance_transactions.reduce((sum,b)=>{requireMatch(b.currency==='usd'&&cents(b.net)&&b.source===d.id);return sum+b.net;},0):null;
  result.status=d.status==='won'?(result.impact===0?'Dispute won':'Dispute won · review remaining balance impact'):
   d.status==='lost'?'Dispute lost · review adjustment':'Dispute requires review';
 }else if(snap.disputed||row.kind==='dispute')result.status='Dispute evidence pending';
 return result;
}
export function compareBooks(row,result,invoice,payments,credit){
 const snap=qboInvoiceSnapshot(invoice,payments);
 requireMatch(!snap.reason&&invoice.Id===row.invoice&&invoice.CustomerRef?.value===row.customer&&invoice.DocNumber===row.ref&&invoice.TotalAmt*100===row.amount&&
  payments.length===1&&payments[0].Id===row.payment&&payments[0].PaymentRefNum===row.ref&&payments[0].UnappliedAmt===0&&payments[0].TotalAmt*100===row.amount);
 let refunded=0;
 if(row.receipt){
  requireMatch(credit?.Id===row.receipt&&credit.CurrencyRef?.value==='USD'&&credit.CustomerRef?.value===row.customer&&credit.DocNumber===row.ref+'R'&&cents(credit.TotalAmt*100)&&credit.TotalAmt>0);
  refunded=credit.TotalAmt*100;
 }
 const ok=snap.netPaidCents===result.gross&&result.refunded===refunded&&invoice.Balance===0;
 result.books=ok?(refunded?'invoice, payment and refund agree':'paid invoice and payment agree'):'amount mismatch requires review';
 if(!ok)result.status='Accounting difference';
 return result;
}
export function payoutCheck(po,items,charges){
 requireMatch(/^po_\w+$/.test(po.id)&&po.livemode===false&&po.currency==='usd'&&cents(po.amount)&&po.amount>0&&typeof po.automatic==='boolean'&&
  ['pending','in_transit','paid','failed','canceled'].includes(po.status)&&cents(po.arrival_date));
 const result={label:'Stripe sandbox payout',amount:po.amount,arrival:new Date(po.arrival_date*1000).toISOString().slice(0,10),payout:po.status,
  match:'Manual payout, no charge allocation inferred',status:['failed','canceled'].includes(po.status)?'Payout requires review':'Provider status only'};
 if(!po.automatic)return result;
 if(!items||items.has_more||!Array.isArray(items.data)||!items.data.length)return {...result,match:'Incomplete payout detail',status:result.status==='Payout requires review'?result.status:'Reconciliation pending'};
 const ids=new Set();let sum=0;
 for(const tx of items.data){
  requireMatch(/^txn_\w+$/.test(tx.id)&&!ids.has(tx.id)&&tx.currency==='usd'&&cents(tx.net));
  ids.add(tx.id);
  // A payout may include its own balancing debit. Other payouts remain in the batch.
  if(tx.id===po.balance_transaction||tx.source===po.id){
   requireMatch(tx.id===po.balance_transaction&&tx.source===po.id&&tx.type==='payout'&&tx.net===-po.amount);
   continue;
  }
  sum+=tx.net;
  requireMatch(cents(sum));
 }
 result.batch=sum;
 result.breakdown=items.data.filter(t=>t.id!==po.balance_transaction).map(t=>({type:t.type??'entry',net:t.net}));
 const linked=charges.filter(r=>ids.has(r.transaction)).length;
 result.match=sum===po.amount?'Batch total agrees · '+linked+' tracked charge(s)':'Payout total differs';
 if(sum!==po.amount)result.status='Payout requires review';
 return result;
}
