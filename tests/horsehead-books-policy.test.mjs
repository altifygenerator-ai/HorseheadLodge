import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canonicalDesk,invoiceConflict} from '../supabase/functions/horsehead-books/policy.js';
test('staff desk redirect is an explicit HTTPS origin, not a stale preview or user-supplied path',()=>{
 assert.equal(canonicalDesk('https://staff.example.test'),'https://staff.example.test/operations/integrations');
 for(const raw of [undefined,'http://staff.example.test','https://u:p@staff.example.test','https://staff.example.test:1234','https://staff.example.test/foo','https://staff.example.test?q=1','https://staff.example.test#fragment'])assert.throws(()=>canonicalDesk(raw));
});
test('invoice duplicate review uses actual draft ID and matching amount/date, never an unrelated historical document number',()=>{
 const draft={id:'fixture-draft',amount:'100.00',deadline:'2030-10-01',day:'2030-10-09'};
 assert.equal(invoiceConflict([{DocNumber:'1839',TotalAmt:10,DueDate:'2030-01-01'}],draft),false);
 assert.equal(invoiceConflict([{PrivateNote:'Lodge draft fixture-draft',TotalAmt:10}],draft),true);
 assert.equal(invoiceConflict([{TotalAmt:'100',DueDate:'2030-10-01'}],draft),true);
 assert.equal(invoiceConflict([{TotalAmt:100,Line:[{SalesItemLineDetail:{ServiceDate:'2030-10-09'}}]}],draft),true);
 assert.equal(invoiceConflict([{TotalAmt:100,DueDate:'2030-01-01'}],draft),false);
 assert.equal(invoiceConflict(Array(1000).fill({}),draft),true);
});
