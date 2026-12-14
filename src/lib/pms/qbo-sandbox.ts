import {qboInvoiceSnapshot} from './shadow-payment.mjs';
import { database } from '@/lib/venue/db';
import { openTokens, sealTokens, stagingOrigin, validateTokenResponse } from './sandbox-provider.mjs';
export function qboConfig() {
  if(process.env.HORSEHEAD_QBO_MODE!=='sandbox'||process.env.NEXT_PUBLIC_SITE_LIVE!=='false'||process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE!=='false'||
     process.env.HORSEHEAD_SMS_MODE!=='shadow'||process.env.HORSEHEAD_SEND_MODE!=='shadow'||process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS!=='false')return null;
  const clientId=process.env.QUICKBOOKS_CLIENT_ID??'',clientSecret=process.env.QUICKBOOKS_CLIENT_SECRET??'';
  const realm=process.env.QUICKBOOKS_SANDBOX_REALM_ID??'',key=process.env.QUICKBOOKS_TOKEN_ENCRYPTION_KEY??'';
  if(!clientId||!clientSecret||!/^\d{1,40}$/.test(realm)||!/^[a-fA-F0-9]{64}$/.test(key))return null;
  try{return {clientId,clientSecret,realm,key,origin:stagingOrigin(process.env.HORSEHEAD_PUBLIC_URL??'')};}catch{return null;}
}
type Config=NonNullable<ReturnType<typeof qboConfig>>;
async function tokenRequest(config:Config,body:URLSearchParams) {
  const response=await fetch('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer',{
    method:'POST',headers:{Authorization:'Basic '+Buffer.from(config.clientId+':'+config.clientSecret).toString('base64'),
      Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
    body,cache:'no-store',signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!response.ok)throw Error('Token authorization failed');
  return validateTokenResponse(await response.json());
}
export async function exchangeSandboxCode(config:Config,code:string) {
  const tokens=await tokenRequest(config,new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:config.origin+'/api/quickbooks/callback'}));
  // Verify the expected sandbox company before storing any credentials.
  const response=await fetch('https://sandbox-quickbooks.api.intuit.com/v3/company/'+config.realm+'/companyinfo/'+config.realm,{
    method:'GET',headers:{Authorization:'Bearer '+tokens.access_token,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!response.ok)throw Error('Sandbox verification failed');
  const company=await response.json();
  if(!company.CompanyInfo)throw Error('Missing sandbox company');
  const envelope=sealTokens(tokens,config.key,config.realm);
  await database()`insert into pms_private.qbo_sandbox_connection(realm_id,token_ciphertext,access_expires_at,refresh_expires_at)
  values(${config.realm},${envelope},now()+${tokens.expires_in}*interval '1 second',now()+${tokens.x_refresh_token_expires_in}*interval '1 second')
  on conflict(realm_id) do update set token_ciphertext=excluded.token_ciphertext,access_expires_at=excluded.access_expires_at,refresh_expires_at=excluded.refresh_expires_at,updated_at=now()`;
}
// Lock only for refreshing tokens. Commit a rotated token before making
// subsequent reads, so an API read failure cannot roll back the refresh.
async function getSandboxAccess(config:Config):Promise<string|null> {
 return database().begin(async tx=>{
   const [row]=await tx<{token_ciphertext:string;access_expires_at:Date;refresh_expires_at:Date}[]>`select token_ciphertext,access_expires_at,refresh_expires_at from pms_private.qbo_sandbox_connection where realm_id=${config.realm} for update`;
   if(!row||+row.refresh_expires_at<=Date.now())return null;
   let tokens=openTokens(row.token_ciphertext,config.key,config.realm);
   if(+row.access_expires_at<=Date.now()+120000){
      tokens=await tokenRequest(config,new URLSearchParams({grant_type:'refresh_token',refresh_token:tokens.refresh_token}));
      await tx`update pms_private.qbo_sandbox_connection set token_ciphertext=${sealTokens(tokens,config.key,config.realm)},
      access_expires_at=now()+${tokens.expires_in}*interval '1 second',refresh_expires_at=now()+${tokens.x_refresh_token_expires_in}*interval '1 second',updated_at=now() where realm_id=${config.realm}`;
   }
   return tokens.access_token;
 });
}
export async function qboSandboxRead(entity:'companyinfo'|'invoice'|'payment',id:string,expectedRealm:string) {
 const config=qboConfig();
 if(!config||config.realm!==expectedRealm||!/^\d{1,40}$/.test(id))throw Error('sandbox_not_configured');
 const token=await getSandboxAccess(config);if(!token)throw Error('authorization_required');
 const response=await fetch('https://sandbox-quickbooks.api.intuit.com/v3/company/'+config.realm+'/'+entity+'/'+id,{
   method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(8000),redirect:'error'});
 if(!response.ok)throw Error('provider_read_failed');
 return response.json();
}
export async function probeQboSandbox() {
 const config=qboConfig();if(!config)return 'not_configured';
 try{
  const data=await qboSandboxRead('companyinfo',config.realm,config.realm);
  return data.CompanyInfo?'verified_read_only':'unavailable';
 }catch{return 'authorization_required_or_failed';}
}

// Inspect a bounded sample only. Never persist names, amounts, or provider IDs.
export async function probeInvoiceAllocation(){
 const config=qboConfig();
 if(!config)return 'disabled';
 try{
  const token=await getSandboxAccess(config);
  if(!token)return 'authorization_required';
  const url=new URL('https://sandbox-quickbooks.api.intuit.com/v3/company/'+config.realm+'/query');
  url.searchParams.set('query','SELECT * FROM Invoice MAXRESULTS 25');
  const response=await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},
    cache:'no-store',signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!response.ok)return 'invoice_query_failed';
  const {QueryResponse}=await response.json();
  if(!QueryResponse)return 'invoice_response_unavailable';
  const rows=QueryResponse.Invoice??[];
  if(!rows.length)return 'no_sample_invoices';
  const invoice=rows.find((row:{LinkedTxn?:{TxnType:string;TxnId:string}[]})=>
   row.LinkedTxn?.length===1&&row.LinkedTxn[0].TxnType==='Payment'&&/^\d{1,40}$/.test(row.LinkedTxn[0].TxnId));
  if(!invoice)return 'no_single_payment_invoice_in_sample';
  const id=invoice.LinkedTxn[0].TxnId;
  const {Payment}=await qboSandboxRead('payment',id,config.realm);
  if(Payment?.Id!==id)return 'payment_identity_review';
  const snapshot=qboInvoiceSnapshot(invoice,[Payment]);
  if(snapshot.reason)return snapshot.reason;
  if(!snapshot.netPaidCents||Payment.UnappliedAmt!==0)return 'payment_balance_review';
  return invoice.Balance===0?'one_paid_invoice_reconciled':'one_partial_invoice_reconciled';
 }catch{return 'sample_read_failed';}
}

// Internal request helper, never exposed as a server action. Only the three
// sandbox entity types below support writes. No email or send endpoints.
export async function bridgeRequest(realm:string,kind:'Customer'|'Invoice'|'Payment'|'Item'|'RefundReceipt'|'Account',key:string,body?:object){
 const cfg=qboConfig();
 if(!cfg||cfg.realm!==realm||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration'||process.env.HORSEHEAD_SANDBOX_CHECKOUT!=='true')throw Error('disabled');
 const token=await getSandboxAccess(cfg);
 if(!token)throw Error('authorization_required');
 const base='https://sandbox-quickbooks.api.intuit.com/v3/company/'+realm+'/';
 const path=kind.toLowerCase();
 if(body?(kind==='Item'||kind==='Account'||!/^hh-[a-z]+-[a-f0-9-]{36}$/.test(key)):!/^\d{1,40}$/.test(key))throw Error('invalid_reference');
 const url=kind==='Account'?base+'query?query='+encodeURIComponent("select * from Account where AccountType = 'Bank' and Active = true maxresults 1"):kind==='Item'?base+'query?query='+encodeURIComponent("select * from Item where Type = 'Service' and Active = true maxresults 1"):
  base+path+(body?'?requestid='+key:'/'+key);
 const r=await fetch(url,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
  headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json'},
  redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7500)});
 const result=await r.json();
 if(!r.ok)throw Error('qbo_'+path+'_'+r.status);
 const entity=kind==='Account'?result.QueryResponse?.Account?.[0]:kind==='Item'?result.QueryResponse?.Item?.[0]:result[kind];
 if(!entity||!/^\d{1,40}$/.test(entity.Id)||(!body&&kind!=='Item'&&kind!=='Account'&&entity.Id!==key))throw Error('identity_review');
 return entity;
}
