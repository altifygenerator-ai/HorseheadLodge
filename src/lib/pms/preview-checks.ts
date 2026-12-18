// Server-only. Return fixed labels, never environment values or exception text.
import 'server-only';
export function previewChecks(){
 const env=process.env;
 const origin=env.VERCEL_BRANCH_URL?'https://'+env.VERCEL_BRANCH_URL:'';
 const tests:Record<string,(v:string)=>boolean>={
  DATABASE_URL:v=>{
   const u=new URL(v);
   return u.protocol==='postgresql:'&&u.username.startsWith('horsehead_app.')&&!!u.password&&
     u.hostname.endsWith('.pooler.supabase.com')&&['5432','6543'].includes(u.port)&&u.pathname==='/postgres'&&
     ['require','verify-full'].includes(u.searchParams.get('sslmode')??'');
  },
  HORSEHEAD_STAFF_SECRET:v=>v.length>=32,
  HORSEHEAD_RECEIPT_SECRET:v=>v.length>=24,
  HORSEHEAD_OFFER_SECRET:v=>v.length>=24,
  CRON_SECRET:v=>v.length>=24,
  QUICKBOOKS_TOKEN_ENCRYPTION_KEY:v=>/^[a-f0-9]{64}$/i.test(v),
  STRIPE_SECRET_KEY:v=>/^(sk|rk)_test_\S+$/.test(v),
  STRIPE_WEBHOOK_SECRET:v=>/^whsec_\S+$/.test(v),
  STRIPE_SANDBOX_ACCOUNT_ID:v=>/^acct_[a-z0-9]+$/i.test(v),
  QUICKBOOKS_CLIENT_ID:v=>!/\s/.test(v),
  QUICKBOOKS_CLIENT_SECRET:v=>!/\s/.test(v),
  QUICKBOOKS_SANDBOX_REALM_ID:v=>/^\d{1,40}$/.test(v),
  QUICKBOOKS_WEBHOOK_VERIFIER:v=>!/\s/.test(v),
  HORSEHEAD_GRAPH_TENANT_ID:v=>v==='bd4a9c8b-6d3f-4fd7-ae85-6ab54fed4cda',
  HORSEHEAD_GRAPH_CLIENT_ID:v=>v==='2c5f7215-d79c-4c86-abfb-e8aac43333d5',
  HORSEHEAD_GRAPH_CLIENT_SECRET:v=>v.length>=16&&!/\s/.test(v),
  HORSEHEAD_GRAPH_MAILBOX:v=>v.toLowerCase()==='contact@horseheadlakelodge.com',
  HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID:v=>v.length<=2048&&!/\s/.test(v),
  HORSEHEAD_GRAPH_CALENDAR_ID:v=>v.length<=2048&&!/\s/.test(v),
  OPENAI_API_KEY:v=>/^sk-\S+$/.test(v),
  HORSEHEAD_PUBLIC_URL:v=>v===origin,
  HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS:v=>v==='false',
  HORSEHEAD_SEND_MODE:v=>v==='shadow',
  HORSEHEAD_SMS_MODE:v=>v==='shadow',
  HORSEHEAD_WEBHOOK_INGEST_MODE:v=>v==='sandbox',
  HORSEHEAD_SANDBOX_CHECKOUT:v=>v==='true',
  HORSEHEAD_STRIPE_PROBE_MODE:v=>v==='sandbox',
  HORSEHEAD_QBO_MODE:v=>v==='sandbox',
  NEXT_PUBLIC_SITE_LIVE:v=>v==='false'&&process.env.NEXT_PUBLIC_SITE_LIVE==='false',
  NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:v=>v==='false'&&process.env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false',
  HORSEHEAD_OPENAI_MODEL:v=>!/\s/.test(v),
  VERCEL_ENV:v=>v==='preview',
  VERCEL_GIT_COMMIT_REF:v=>v==='feature/horsehead-staging-integration',
 };
 return Object.entries(tests).map(([key,check])=>{
  const v=env[key];
  let status='Check format or target';
  try{
   if(!v)status='Missing';
   else if(v.trim()!==v)status='Extra whitespace';
   else if(check(v))status='Configured';
  }catch{/* never return raw parser errors */}
  return {key,status};
 });
}
