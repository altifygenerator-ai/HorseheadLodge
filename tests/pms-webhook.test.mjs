import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {stripeSandboxEnvelope,quickbooksSandboxEnvelope,WebhookError} from '../src/lib/pms/webhook-envelope.mjs';
const stripeSecret='whsec_test_fixture', account='acct_test123', now=1700000000000;
const signStripe=(raw,t=now/1000)=>'t='+t+',v1='+createHmac('sha256',stripeSecret).update(t+'.').update(raw).digest('hex');
const stripeBody=overrides=>Buffer.from(JSON.stringify({id:'evt_test',object:'event',type:'payment_intent.succeeded',livemode:false,data:{object:{id:'pi_test'}},...overrides}));
const qboSecret='qbo_test_fixture',realm='12345';
const qboBody=events=>Buffer.from(JSON.stringify(events));
const signQbo=raw=>createHmac('sha256',qboSecret).update(raw).digest('base64');
const event={id:'event-test',specversion:'1.0',type:'qbo.payment.created.v1',intuitaccountid:realm,intuitentityid:'42'};
const status=n=>e=>e instanceof WebhookError && e.status===n;
test('Stripe accepts signed current sandbox events and extracts identifiers only',()=>{
 const raw=stripeBody();assert.deepEqual(stripeSandboxEnvelope(raw,signStripe(raw),stripeSecret,account,now),[{provider:'stripe',account,eventId:'evt_test',eventType:'payment_intent.succeeded',entityId:'pi_test'}]);
});
test('Stripe rejects stale, tampered, live and other-account events',()=>{
 const raw=stripeBody();assert.throws(()=>stripeSandboxEnvelope(raw,signStripe(raw,now/1000-301),stripeSecret,account,now),status(401));
 assert.throws(()=>stripeSandboxEnvelope(stripeBody({id:'evt_other'}),signStripe(raw),stripeSecret,account,now),status(401));
 for(const overrides of [{livemode:true},{account:'acct_other'}]){const body=stripeBody(overrides);assert.throws(()=>stripeSandboxEnvelope(body,signStripe(body),stripeSecret,account,now),status(403));}
});
test('QuickBooks verifies CloudEvents and ignores unrelated realms and entities',()=>{
 const raw=qboBody([event,{...event,id:'other',intuitaccountid:'999'},{...event,id:'vendor',type:'qbo.vendor.updated.v1'}]);
 assert.deepEqual(quickbooksSandboxEnvelope(raw,signQbo(raw),qboSecret,realm),[{provider:'quickbooks',account:realm,eventId:'event-test',eventType:'qbo.payment.created.v1',entityId:'42'}]);
});
test('QuickBooks rejects tampered signatures and missing entity identifiers',()=>{
 const raw=qboBody([event]);assert.throws(()=>quickbooksSandboxEnvelope(qboBody([{...event,intuitentityid:'43'}]),signQbo(raw),qboSecret,realm),status(401));
 const bad=qboBody([{...event,intuitentityid:null}]);assert.throws(()=>quickbooksSandboxEnvelope(bad,signQbo(bad),qboSecret,realm),status(400));
});
test('Intuit grouped changes enforce signature and realm and keep stable keys on retry',()=>{
 const entity={name:'Invoice',operation:'Create',id:'23',lastUpdated:'2026-12-14T11:57:00-0600'};
 const group={realmId:realm,dataChangeEvent:{entities:[entity]}};
 const body=(...eventNotifications)=>qboBody({eventNotifications});
 const receive=raw=>quickbooksSandboxEnvelope(raw,signQbo(raw),qboSecret,realm);
 const raw=body(group);
 const events=receive(raw);
 assert.equal(events.length,1);
 assert.equal(events[0].entityId,'23');
 assert.equal(events[0].eventType,'qbo.invoice.create.v1');
 assert.deepEqual(receive(body({...group,realmId:'999'},group)),events);
 assert.throws(()=>quickbooksSandboxEnvelope(raw,signQbo(body()),qboSecret,realm),status(401));
 assert.throws(()=>receive(body({...group,dataChangeEvent:{entities:[{...entity,id:null}]}})),status(400));
});
