import {checkAccount} from './staff-auth';
import { randomBytes, createHmac, timingSafeEqual, scrypt as scryptCallback, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { cookies } from 'next/headers';
import { database } from './db';

const previewAccess=()=>process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration';
const scrypt=promisify(scryptCallback);
export function sameSecret(given: string, secret: string | undefined) {
  if (!secret || secret.length < 24) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
function signature(value: string, secret: string) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}
export type StaffIdentity={email:string;name:string;role:'owner'|'manager'|'staff';session_version:number};
export async function currentStaff():Promise<StaffIdentity|null> {
  const secret=process.env.HORSEHEAD_STAFF_SECRET;
  const session=(await cookies()).get('horsehead-operations')?.value;
  if(!secret||!session||session.length>1500)return null;
  const [data,mac,...extra]=session.split('.');
  if(extra.length||!mac||!sameSecret(mac,signature(data,secret)))return null;
  try{
    const claim=JSON.parse(Buffer.from(data,'base64url').toString('utf8'));
    if(!Number.isFinite(claim.until)||claim.until<=Date.now())return null;
    if(claim.email==='bootstrap'&&process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS==='true'){
      const [count]=await database()`select count(*)::int as n from venue_staff_users`;
      return count.n===0?{email:'bootstrap',name:'Setup administrator',role:'owner',session_version:0}:null;
    }
    const [user]=await database()<StaffIdentity[]>`select email,name,role,session_version from venue_staff_users where email=${claim.email} and enabled and (${previewAccess()} or not exists(select 1 from pms_private.preview_invite i where i.email=venue_staff_users.email))`;
    return user&&user.session_version===claim.version?user:null;
  }catch{return null;}
}
export async function isStaff() { return Boolean(await currentStaff()); }

async function passwordMatches(password:string,stored:string) {
  const [algorithm,salt,hash]=stored.split(':');
  if(algorithm!=='scrypt'||!salt||!hash||password.length>256)return false;
  const result=await scrypt(password,Buffer.from(salt,'hex'),64) as Buffer;
  const expected=Buffer.from(hash,'hex');
  return expected.length===result.length&&timingSafeEqual(result,expected);
}
export async function signIn(password:string,email='',replacement?:string) {
  const secret=process.env.HORSEHEAD_STAFF_SECRET;
  if(!secret||secret.length<32||password.length>256||email.length>254||!process.env.DATABASE_URL)return false;
  const address=email.trim().toLowerCase();
  const sql=database();
  const key=createHash('sha256').update(address||'bootstrap').digest('hex');
  const [limit]=await sql`insert into venue_staff_login_limits(key,attempts,expires_at) values(${key},1,now()+interval '10 minutes')
    on conflict(key) do update set attempts=case when venue_staff_login_limits.expires_at<=now() then 1 else venue_staff_login_limits.attempts+1 end,
      expires_at=case when venue_staff_login_limits.expires_at<=now() then now()+interval '10 minutes' else venue_staff_login_limits.expires_at end
    returning attempts`;
  if(limit.attempts>8)return false;
  let identity:StaffIdentity|null=null;
  if(!address && process.env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS==='true'){
    const [count]=await sql`select count(*)::int as n from venue_staff_users`;
    if(count.n===0&&sameSecret(password,secret))identity={email:'bootstrap',name:'Setup administrator',role:'owner',session_version:0};
  } else {
    const [user]=await sql<(StaffIdentity&{password_hash:string})[]>`select * from venue_staff_users where email=${address} and enabled and (${previewAccess()} or not exists(select 1 from pms_private.preview_invite i where i.email=venue_staff_users.email))`;
    // Perform equivalent work even for an unknown username.
    const hash=user?.password_hash??'scrypt:'+('00'.repeat(16))+':'+('00'.repeat(64));
    if(user&&hash.startsWith('initial:')&&previewAccess()&&user.role==='manager'){
      const [,expires,...parts]=hash.split(':');
      if(!(Number(expires)>Date.now())||!await passwordMatches(password,parts.join(':')))return false;
      if(!replacement||replacement.length<14||replacement.length>128||replacement.trim()===password.trim())return 'replace' as const;
      const salt=randomBytes(16),keyBytes=await scrypt(replacement,salt,64) as Buffer;
      const next='scrypt:'+salt.toString('hex')+':'+keyBytes.toString('hex');
      const [updated]=await sql<StaffIdentity[]>`update venue_staff_users set password_hash=${next},session_version=session_version+1 where email=${address} and enabled and role='manager' and password_hash=${hash} returning email,name,role,session_version`;
      if(!updated)return false;
      identity=updated;
    }else if(replacement!==undefined)return false;
    else if(user&&hash.startsWith('supabase:')){
      if(await checkAccount(address,password,hash))identity=user;
    }else if(await passwordMatches(password,hash)&&user)identity=user;
  }
  if(!identity)return false;
  await sql.begin(async tx=>{
    await tx`delete from venue_staff_login_limits where key=${key}`;
    await tx`insert into venue_staff_audit(actor,action) values(${identity!.email},'sign_in')`;
  });
  const data=Buffer.from(JSON.stringify({email:identity.email,version:identity.session_version,until:Date.now()+8*60*60*1000})).toString('base64url');
  (await cookies()).set('horsehead-operations',data+'.'+signature(data,secret),{
    httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/operations',maxAge:8*60*60,
  });
  return true;
}
export async function signOut(){
  (await cookies()).set('horsehead-operations','',{path:'/operations',maxAge:0,httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production'});
}
export function verifyReceipt(request: Request, body: string) {
  const secret = process.env.HORSEHEAD_RECEIPT_SECRET;
  const timestamp = request.headers.get('x-horsehead-timestamp') ?? '';
  const mac = request.headers.get('x-horsehead-signature') ?? '';
  if (!secret || secret.length < 24 || !/^\d{10}$/.test(timestamp) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  return sameSecret(mac, signature(timestamp + '.' + body, secret));
}

