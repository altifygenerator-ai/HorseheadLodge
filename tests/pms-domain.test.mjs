import test from 'node:test';
import assert from 'node:assert/strict';
import {validDate,stayRange,findConflicts,paymentDecision} from '../src/lib/pms/domain.mjs';
test("valid leap day",()=>assert.equal((()=>validDate("2028-02-29")===true)(),true));
test("invalid date",()=>assert.equal((()=>validDate("2026-02-30")===false)(),true));
test("adjacent stays",()=>assert.equal((()=>findConflicts([{resourceId:"c3",start:"2026-12-12",end:"2026-12-14"}],[{resourceId:"c3",start:"2026-12-14",end:"2026-12-16",state:"confirmed"}]).length===0)(),true));
test("overlap",()=>assert.equal((()=>findConflicts([{resourceId:"c3",start:"2026-12-12",end:"2026-12-14"}],[{resourceId:"c3",start:"2026-12-13",end:"2026-12-16",state:"external"}]).length===1)(),true));
test("other cabin",()=>assert.equal((()=>findConflicts([{resourceId:"c3",start:"2026-12-12",end:"2026-12-14"}],[{resourceId:"c2",start:"2026-12-13",end:"2026-12-16",state:"confirmed"}]).length===0)(),true));
test("wedding multi-resource conflict",()=>assert.equal((()=>findConflicts([{resourceId:"venue",start:"2026-12-12",end:"2026-12-14"},{resourceId:"c3",start:"2026-12-12",end:"2026-12-14"}],[{resourceId:"c3",start:"2026-12-13",end:"2026-12-16",state:"held"}]).length===1)(),true));
test("released block",()=>assert.equal((()=>findConflicts([{resourceId:"c3",start:"2026-12-12",end:"2026-12-14"}],[{resourceId:"c3",start:"2026-12-13",end:"2026-12-16",state:"released"}]).length===0)(),true));
const now="2026-12-07T20:00:00Z";
for(const [name,reservation,snapshot,action] of [
  [
    "qualifying deposit",
    {
      "kind": "wedding",
      "state": "held",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "realm-test",
      "reference": "invoice-test",
      "currency": "USD",
      "verified": true,
      "netPaidCents": 50000
    },
    "confirm_in_transaction"
  ],
  [
    "partial deposit",
    {
      "kind": "wedding",
      "state": "held",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "realm-test",
      "reference": "invoice-test",
      "currency": "USD",
      "verified": true,
      "netPaidCents": 49999
    },
    "await_payment"
  ],
  [
    "unverified notification",
    {
      "kind": "wedding",
      "state": "held",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "realm-test",
      "reference": "invoice-test",
      "currency": "USD",
      "verified": false,
      "netPaidCents": 50000
    },
    "review"
  ],
  [
    "wrong invoice",
    {
      "kind": "wedding",
      "state": "held",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "realm-test",
      "reference": "other",
      "currency": "USD",
      "verified": true,
      "netPaidCents": 50000
    },
    "review"
  ],
  [
    "wrong company",
    {
      "kind": "wedding",
      "state": "held",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "other",
      "reference": "invoice-test",
      "currency": "USD",
      "verified": true,
      "netPaidCents": 50000
    },
    "review"
  ],
  [
    "wrong currency",
    {
      "kind": "wedding",
      "state": "held",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "realm-test",
      "reference": "invoice-test",
      "currency": "CAD",
      "verified": true,
      "netPaidCents": 50000
    },
    "review"
  ],
  [
    "expired hold",
    {
      "kind": "wedding",
      "state": "held",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-07T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "realm-test",
      "reference": "invoice-test",
      "currency": "USD",
      "verified": true,
      "netPaidCents": 50000
    },
    "review"
  ],
  [
    "cancelled reservation",
    {
      "kind": "wedding",
      "state": "cancelled",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "realm-test",
      "reference": "invoice-test",
      "currency": "USD",
      "verified": true,
      "netPaidCents": 50000
    },
    "review"
  ],
  [
    "duplicate confirmation",
    {
      "kind": "wedding",
      "state": "confirmed",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "realm-test",
      "reference": "invoice-test",
      "currency": "USD",
      "verified": true,
      "netPaidCents": 50000
    },
    "unchanged"
  ],
  [
    "contract still needed",
    {
      "kind": "wedding",
      "state": "held",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": null
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "realm-test",
      "reference": "invoice-test",
      "currency": "USD",
      "verified": true,
      "netPaidCents": 50000
    },
    "await_contract"
  ],
  [
    "payment reversed",
    {
      "kind": "wedding",
      "state": "held",
      "paymentProvider": "quickbooks",
      "providerAccountId": "realm-test",
      "paymentReference": "invoice-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": true,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "quickbooks",
      "providerAccountId": "realm-test",
      "reference": "invoice-test",
      "currency": "USD",
      "verified": true,
      "netPaidCents": 50000,
      "reversed": true
    },
    "review"
  ],
  [
    "stripe cabin payment",
    {
      "kind": "cabin",
      "state": "held",
      "paymentProvider": "stripe",
      "providerAccountId": "acct-test",
      "paymentReference": "pi-test",
      "currency": "USD",
      "requiredCents": 50000,
      "holdExpiresAt": "2026-12-08T20:00:00Z",
      "contractRequired": false,
      "contractAcceptedAt": "2026-12-07T19:00:00Z"
    },
    {
      "provider": "stripe",
      "providerAccountId": "acct-test",
      "reference": "pi-test",
      "currency": "USD",
      "verified": true,
      "netPaidCents": 50000
    },
    "confirm_in_transaction"
  ]
])test(name,()=>assert.equal(paymentDecision(reservation,snapshot,now).action,action));
test('zero nights rejected',()=>assert.throws(()=>stayRange('2026-12-14','2026-12-14')));
test('unavailable inventory fails closed',()=>assert.throws(()=>findConflicts([{resourceId:'c3',start:'2026-12-12',end:'2026-12-14'}],null)));
test('unknown block state fails closed',()=>assert.throws(()=>findConflicts([{resourceId:'c3',start:'2026-12-12',end:'2026-12-14'}],[{resourceId:'c3',start:'2026-12-12',end:'2026-12-14',state:'unknown'}])));

const wedding = {
  kind: 'wedding', state: 'held', paymentProvider: 'quickbooks', providerAccountId: 'demo',
  paymentReference: 'invoice-demo', currency: 'USD', requiredCents: 100,
  holdExpiresAt: '2026-12-08T20:00:00Z', contractRequired: false
};
const paid = {provider:'quickbooks', providerAccountId:'demo', reference:'invoice-demo',
  currency:'USD', verified:true, netPaidCents:100};
test('matching missing currencies cannot qualify', () => {
  assert.equal(paymentDecision({...wedding,currency:undefined},{...paid,currency:undefined},now).action,'review');
});
test('unknown contract requirement requires staff review', () => {
  assert.equal(paymentDecision({...wedding,contractRequired:null},paid,now).action,'review');
});
test('invalid or future signature cannot satisfy contract', () => {
  for (const contractAcceptedAt of ['invalid','2027-01-01T00:00:00Z']) {
    assert.equal(paymentDecision({...wedding,contractRequired:true,contractAcceptedAt},paid,now).action,'await_contract');
  }
});
test('confirmed balance shortfall goes to review', () => {
  assert.equal(paymentDecision({...wedding,state:'confirmed'},{...paid,netPaidCents:50},now).action,'review');
});
