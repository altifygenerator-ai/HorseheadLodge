// Pure sandbox calculation. Do not post entries, issue payments or release inventory.
import {stripePaymentSnapshot,qboInvoiceSnapshot} from './shadow-payment.mjs';
import {createHash} from 'node:crypto';

const valid=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(v);
const review=reason=>({outcome:'review',reason});
export function previewAllocation({mapping:m,account,realm,intent,invoice,payments,recorded,balanceTransaction}){
 if(!m||![m.booking,m.account,m.realm,m.customer,m.invoice,m.intent,m.stripeCustomer].every(valid)||
    !/^acct_/.test(account)||!/^\d+$/.test(realm)||account!==m.account||realm!==m.realm||
    intent?.id!==m.intent||intent.customer!==m.stripeCustomer||invoice?.Id!==m.invoice||
    invoice.CustomerRef?.value!==m.customer)return review('mapping_required');
 const cash=stripePaymentSnapshot(intent), ledger=qboInvoiceSnapshot(invoice,payments);
 if(cash.reason||cash.reversed||cash.disputed||!cash.netPaidCents)return review('check_charge_refund_or_dispute');
 if(ledger.reason||!Number.isSafeInteger(m.invoiceCents)||Math.round(invoice.TotalAmt*100)!==m.invoiceCents||
    cash.netPaidCents!==m.installmentCents)return review('invoice_or_installment_mismatch');
 // Repeated events for a charge must map to one payment even if the proposed invoice changes.
 const key=createHash('sha256').update(JSON.stringify([account,intent.id])).digest('hex');
 if(!Array.isArray(recorded))return review('missing_history');
 const prior=recorded.filter(r=>r.key===key);
 if(prior.length){
  const r=prior[0];
  const applied=payments.find(p=>p.Id===r.payment);
  return prior.length===1&&r.booking===m.booking&&r.realm===realm&&r.invoice===m.invoice&&
   applied?.Line.length===1&&Math.round(applied.Line[0].Amount*100)===cash.netPaidCents&&
   applied.Line[0].LinkedTxn[0].TxnId===m.invoice&&applied.UnappliedAmt===0?
    {outcome:'already_recorded',key}:review('conflicting_payment_reference');
 }
 // A manual or previously unclassified receipt may represent this same charge.
 if(payments.some(p=>!recorded.some(r=>r.payment===p.Id&&r.realm===realm&&r.invoice===m.invoice&&r.booking===m.booking)))
  return review('unmatched_existing_payment');
 if(payments.some(p=>p.PaymentRefNum===intent.id||p.UnappliedAmt!==0))return review('existing_payment_or_credit');
 const due=m.invoiceCents-ledger.netPaidCents;
 if(cash.netPaidCents>due)return review('overpayment');
 const bt=balanceTransaction;
 if(bt&&(bt.id!==intent.latest_charge.balance_transaction||!valid(bt.id)||bt.source!==intent.latest_charge.id||
    bt.currency!=='usd'||bt.amount!==cash.netPaidCents||!Number.isSafeInteger(bt.fee)||bt.fee<0||
    bt.fee>bt.amount||bt.net!==bt.amount-bt.fee))return review('fee_mismatch');
 return {outcome:'proposed_only',key,booking:m.booking,customer:m.customer,invoice:m.invoice,
  appliedCents:cash.netPaidCents,remainingCents:due-cash.netPaidCents,
  feeCents:bt?.fee??null,netCents:bt?.net??null,settlement:'unverified'};
}
