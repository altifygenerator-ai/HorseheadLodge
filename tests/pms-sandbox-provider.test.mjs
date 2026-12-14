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
