'use server';
import {inviteLodgeManager} from '@/lib/venue/graph';
import {productionDesk} from '@/lib/venue/access';
import {activateAccount,staffAuthReady} from '@/lib/venue/staff-auth';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {randomBytes,createHash,scrypt} from 'node:crypto';
import {promisify} from 'node:util';
import {redirect} from 'next/navigation';
const preview=()=>(productionDesk()||(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration'));
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
export async function issue(_:string,f:FormData){
 const user=await currentStaff();
 if(!preview()||user?.role!=='owner'||user.email==='bootstrap')return '';
 const email=String(f.get('email')),code=randomBytes(24).toString('hex'),sql=database();
 const rows=await sql`with issued as (update pms_private.preview_invite set digest=${digest(code)},expires_at=now()+interval '24 hours' where email=${email} and activated_at is null returning email)
 insert into venue_staff_audit(actor,action) select ${user.email},'Issued staff access for '||email from issued returning id`;
 return rows.length?code:'';
}
export async function activate(f:FormData){
 if(!preview())redirect('/operations');
 const operator=await currentStaff();
 const direct=f.get('direct')==='yes';
 if(direct&&(!operator||operator.role!=='owner'||operator.email==='bootstrap'))redirect('/operations');
 const email=String(f.get('email')).trim().toLowerCase(),code=String(f.get('code')).trim(),pass=String(f.get('password'));
 const sql=database(),bad='/operations/setup?error=1';
 if((direct?!['scott@horseheadlakelodge.com','olivia@horseheadlakelodge.com'].includes(email):!/^[a-f0-9]{48}$/.test(code))||pass.length<14||pass.length>128||pass!==f.get('repeat'))redirect(bad);
 const key=digest(code);
 let success=false;
 try{
 success=await sql.begin(async tx=>{
 const [record]=await tx`select u.password_hash from pms_private.preview_invite i join venue_staff_users u using(email) where i.email=${email} and (${direct} or (i.digest=${key} and i.expires_at>now())) and i.activated_at is null and not u.enabled and u.role='manager' for update of i,u`;
 if(!record)return false;
 let stored:string;
 if(staffAuthReady()||record.password_hash.startsWith('supabase:')||process.env.HORSEHEAD_STAFF_AUTH==='supabase'){
   stored=await activateAccount(email,pass,record.password_hash);
 }else{
 const salt=randomBytes(16),hash=await promisify(scrypt)(pass,salt,64) as Buffer;
 stored='scrypt:'+salt.toString('hex')+':'+hash.toString('hex');
 }
 await tx`update pms_private.preview_invite set activated_at=now(),digest=null where email=${email}`;
 await tx`update venue_staff_users set password_hash=${stored},enabled=true,session_version=session_version+1 where email=${email} and role='manager'`;
 await tx`insert into venue_staff_audit(actor,action) values(${direct?operator!.email:email},${direct?'Set initial password for '+email:'Activated staff access'})`;
 return true;
 });
 }catch{success=false}
 redirect(success?(direct?'/operations/setup':'/operations'):bad);
}
export async function revoke(f:FormData){
 const user=await currentStaff();
 if(!preview()||user?.role!=='owner'||user.email==='bootstrap')redirect('/operations');
 await database()`with pending as (update pms_private.preview_invite set activated_at=null,digest=null,expires_at=null where email=${String(f.get('email'))} returning email),
 stopped as (update venue_staff_users u set enabled=false,password_hash=case when u.password_hash like 'supabase:%' then u.password_hash else 'pending' end,session_version=session_version+1 from pending p where u.email=p.email and u.role='manager' returning u.email)
 insert into venue_staff_audit(actor,action) select ${user.email},'Revoked staff access for '||email from stopped`;
 redirect('/operations/setup');
}


export async function inviteOlivia(){
 const user=await currentStaff();
 if(!productionDesk()||user?.role!=='owner'||user.email==='bootstrap')redirect('/operations');
 const email='olivia@horseheadlakelodge.com',code=randomBytes(24).toString('hex'),sql=database();
 const [row]=await sql`update pms_private.preview_invite i set digest=${digest(code)},expires_at=now()+interval '24 hours' from venue_staff_users u where i.email=${email} and i.email=u.email and u.role='manager' and not u.enabled and i.activated_at is null and (i.digest is null or i.expires_at<now()) returning i.email`;
 if(!row)redirect('/operations/setup?error=1');
 const ok=await inviteLodgeManager(code).catch(()=>false);
 if(!ok)await sql`update pms_private.preview_invite set digest=null,expires_at=null where email=${email} and digest=${digest(code)}`;
 await sql`insert into venue_staff_audit(actor,action) values(${user.email},${ok?'Outlook accepted Olivia setup invitation':'Olivia invitation unconfirmed, code invalidated'})`;
 redirect('/operations/setup?'+(ok?'invited=1':'error=1'));
}
