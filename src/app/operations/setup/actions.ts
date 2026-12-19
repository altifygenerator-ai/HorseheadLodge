'use server';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {randomBytes,createHash,scrypt} from 'node:crypto';
import {promisify} from 'node:util';
import {redirect} from 'next/navigation';
const preview=()=>process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration';
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
export async function issue(_:string,f:FormData){
 const user=await currentStaff();
 if(!preview()||user?.role!=='owner'||user.email==='bootstrap')return '';
 const email=String(f.get('email')),code=randomBytes(24).toString('hex'),sql=database();
 const rows=await sql`with issued as (update pms_private.preview_invite set digest=${digest(code)},expires_at=now()+interval '24 hours' where email=${email} and activated_at is null returning email)
 insert into venue_staff_audit(actor,action) select ${user.email},'Issued preview access for '||email from issued returning id`;
 return rows.length?code:'';
}
export async function activate(f:FormData){
 if(!preview())redirect('/operations');
 const email=String(f.get('email')).trim().toLowerCase(),code=String(f.get('code')).trim(),pass=String(f.get('password'));
 const sql=database(),bad='/operations/setup?error=1';
 if(!/^[a-f0-9]{48}$/.test(code)||pass.length<14||pass.length>128||pass!==f.get('repeat'))redirect(bad);
 const key=digest(code);
 const [ok]=await sql`select 1 from pms_private.preview_invite where email=${email} and digest=${key} and activated_at is null and expires_at>now()`;
 if(!ok)redirect(bad);
 const salt=randomBytes(16),hash=await promisify(scrypt)(pass,salt,64) as Buffer;
 const stored='scrypt:'+salt.toString('hex')+':'+hash.toString('hex');
 const rows=await sql`with claimed as (update pms_private.preview_invite set activated_at=now(),digest=null where email=${email} and digest=${key} and activated_at is null and expires_at>now() returning email),
 activated as (update venue_staff_users u set password_hash=${stored},enabled=true,session_version=session_version+1 from claimed c where u.email=c.email and not u.enabled and u.password_hash='pending' and u.role='manager' returning u.email)
 insert into venue_staff_audit(actor,action) select email,'Activated preview access' from activated returning id`;
 redirect(rows.length?'/operations':bad);
}
export async function revoke(f:FormData){
 const user=await currentStaff();
 if(!preview()||user?.role!=='owner'||user.email==='bootstrap')redirect('/operations');
 await database()`with pending as (update pms_private.preview_invite set activated_at=null,digest=null,expires_at=null where email=${String(f.get('email'))} returning email),
 stopped as (update venue_staff_users u set enabled=false,password_hash='pending',session_version=session_version+1 from pending p where u.email=p.email and u.role='manager' returning u.email)
 insert into venue_staff_audit(actor,action) select ${user.email},'Revoked preview access for '||email from stopped`;
 redirect('/operations/setup');
}