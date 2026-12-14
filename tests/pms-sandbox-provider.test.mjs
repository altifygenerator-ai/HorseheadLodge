import {test} from 'node:test';
import assert from 'node:assert/strict';
import {oauthState,matchingState,stateHash,stagingOrigin,sealTokens,openTokens,qboAuthorizationUrl,validateTokenResponse,stripeReadOnlyProbe} from '../src/lib/pms/sandbox-provider.mjs';
test('OAuth accepts only high entropy matched state and a stable HTTPS Vercel origin',()=>{
 const state=oauthState();assert.ok(matchingState(state,state));assert.ok(!matchingState(state,oauthState()));assert.equal(stateHash(state).length,64);
 assert.throws(()=>stagingOrigin('http://fixture.vercel.app'));assert.throws(()=>stagingOrigin('https://fixture.vercel.app/x'));
 const url=new URL(qboAuthorizationUrl('test','https://fixture.vercel.app',state));assert.equal(url.searchParams.get('scope'),'com.intuit.quickbooks.accounting');assert.equal(url.searchParams.get('redirect_uri'),'https://fixture.vercel.app/api/quickbooks/callback');
});
test('encrypted token envelope authenticates realm and rejects modified ciphertext',()=>{
 const key='ab'.repeat(32),value={access_token:'fixture',refresh_token:'fixture2'};
 const sealed=sealTokens(value,key,'42');assert.ok(!sealed.includes('fixture'));assert.deepEqual(openTokens(sealed,key,'42'),value);
 assert.throws(()=>openTokens(sealed,key,'43'));assert.throws(()=>openTokens(sealed,'cd'.repeat(32),'42'));
 assert.throws(()=>validateTokenResponse({access_token:'fixture'}));
});
test('Stripe probe is GET only, rejects wrong mode and wrong account',async()=>{
 let calls=0;const fake=async(url,opts)=>{calls++;assert.equal(url,'https://api.stripe.com/v1/account');assert.equal(opts.method,'GET');return Response.json({id:'acct_fixture'});};
 assert.equal(await stripeReadOnlyProbe('rk_live_fixture','acct_fixture','sandbox',fake),'not_configured');assert.equal(calls,0);
 assert.equal(await stripeReadOnlyProbe('rk_test_fixture','acct_other','sandbox',fake),'account_mismatch');
 assert.equal(await stripeReadOnlyProbe('rk_test_fixture','acct_fixture','sandbox',fake),'verified_read_only');
 assert.equal(await stripeReadOnlyProbe('rk_live_fixture','acct_fixture','shadow',fake),'verified_read_only');assert.equal(calls,3);
});

import {openAIReadOnlyProbe,sandboxWebhookTransportProbes} from '../src/lib/pms/sandbox-provider.mjs';
import {stripeSandboxEnvelope,quickbooksSandboxEnvelope} from '../src/lib/pms/webhook-envelope.mjs';
test('OpenAI probe makes no inference or write request and rejects bad credentials',async()=>{
 let calls=0;
 const fake=async(url,opts)=>{calls++;assert.equal(url,'https://api.openai.com/v1/models');assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,'Bearer sk-fixture');return Response.json({data:[]});};
 assert.equal(await openAIReadOnlyProbe('invalid',fake),'not_configured');assert.equal(calls,0);
 assert.equal(await openAIReadOnlyProbe('sk-fixture',fake),'verified_read_only');assert.equal(calls,1);
 assert.equal(await openAIReadOnlyProbe('sk-fixture',async()=>new Response(null,{status:401})),'authorization_failed');
});
const probeEnv={HORSEHEAD_WEBHOOK_INGEST_MODE:'sandbox',NEXT_PUBLIC_SITE_LIVE:'false',NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:'false',HORSEHEAD_SEND_MODE:'shadow',HORSEHEAD_SMS_MODE:'shadow',HORSEHEAD_PUBLIC_URL:'https://fixture.vercel.app',STRIPE_SANDBOX_ACCOUNT_ID:'acct_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',QUICKBOOKS_SANDBOX_REALM_ID:'12345',QUICKBOOKS_WEBHOOK_VERIFIER:'qbo_fixture'};
test('synthetic probes are signed, unrecognized event types produce no inbox records, invalid signatures rejected',async()=>{
 let calls=0;
 const fake=async(url,opts)=>{
  calls++;assert.equal(opts.method,'POST');assert.equal(opts.redirect,'manual');
  const raw=Buffer.from(opts.body);
  try{
   const events=url.endsWith('/stripe')?stripeSandboxEnvelope(raw,opts.headers['stripe-signature'],probeEnv.STRIPE_WEBHOOK_SECRET,probeEnv.STRIPE_SANDBOX_ACCOUNT_ID):quickbooksSandboxEnvelope(raw,opts.headers['intuit-signature'],probeEnv.QUICKBOOKS_WEBHOOK_VERIFIER,probeEnv.QUICKBOOKS_SANDBOX_REALM_ID);
   assert.deepEqual(events,[]);return new Response(null,{status:200});
  }catch(e){if(typeof e.status!=='number')throw e;return new Response(null,{status:e.status});}
 };
 assert.deepEqual(await sandboxWebhookTransportProbes(probeEnv,fake),{stripe_webhook_transport:'signed_transport_verified',quickbooks_webhook_transport:'signed_transport_verified'});
 assert.equal(calls,4);
 for(const override of [{NEXT_PUBLIC_SITE_LIVE:'true'},{NEXT_PUBLIC_SITE_LIVE:undefined},{HORSEHEAD_SEND_MODE:'live'},{HORSEHEAD_SMS_MODE:'live'},{HORSEHEAD_WEBHOOK_INGEST_MODE:'disabled'},{HORSEHEAD_PUBLIC_URL:'https://horseheadlakelodge.com'}]){
  assert.deepEqual(await sandboxWebhookTransportProbes({...probeEnv,...override},fake),{stripe_webhook_transport:'disabled',quickbooks_webhook_transport:'disabled'});
 }
 assert.equal(calls,4);
 assert.deepEqual(await sandboxWebhookTransportProbes(probeEnv,async()=>new Response(null,{status:401})),{stripe_webhook_transport:'access_or_signature_blocked',quickbooks_webhook_transport:'access_or_signature_blocked'});
 assert.deepEqual(await sandboxWebhookTransportProbes(probeEnv,async()=>new Response(null,{status:503})),{stripe_webhook_transport:'receiver_disabled_or_unavailable',quickbooks_webhook_transport:'receiver_disabled_or_unavailable'});
});

test('model visibility is separate from successful authentication',async()=>{
 const models=async()=>Response.json({data:[{id:'fixture'}]});
 assert.equal(await openAIReadOnlyProbe('sk-fixture',models,''),'authenticated_model_not_configured');
 assert.equal(await openAIReadOnlyProbe('sk-fixture',models,'other'),'authenticated_model_not_listed');
 assert.equal(await openAIReadOnlyProbe('sk-fixture',models,'fixture'),'authenticated_model_listed');
});
