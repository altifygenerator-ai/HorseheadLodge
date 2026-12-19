// Local-only first-owner bootstrap for the dedicated, empty Horsehead staging database.
// Read a JSON object on stdin. Never put passwords in arguments, source, or logs.
import {randomBytes,scryptSync} from 'node:crypto';
import postgres from 'postgres';

async function main(){
 let raw='';
 for await(const chunk of process.stdin){raw+=chunk;if(raw.length>8192)throw Error('invalid_input');}
 let input;
 try{input=JSON.parse(raw);}catch{throw Error('invalid_input');}
 const {databasePassword,email:address,name,password}=input??{};
 const email=typeof address==='string'?address.trim().toLowerCase():'';
 if(typeof databasePassword!=='string'||!databasePassword||databasePassword.length>1024||
    !/^\S+@\S+\.\S+$/.test(email)||email.length>254||
    typeof name!=='string'||!name.trim()||name.length>120||
    typeof password!=='string'||password.length<14||password.length>256)throw Error('invalid_input');
 // Restrict to the exact preview project's shared pooler and application login.
 const url='postgresql://horsehead_app.jfvogwrrvvgzllnrxkgn:'+encodeURIComponent(databasePassword)+'@aws-1-ca-central-1.pooler.supabase.com:6543/postgres?sslmode=require';
 const sql=postgres(url,{max:1,prepare:false,connect_timeout:10});
 try{
  const [runtime]=await sql`select current_user='horsehead_app' and pg_has_role(current_user,'horsehead_runtime','USAGE')
   and row_security_active('public.venue_staff_users'::regclass) and row_security_active('pms_private.webhook_inbox'::regclass) as restricted`;
  if(!runtime?.restricted)throw Error('unexpected_runtime_role');
  console.log('PASS: connected using restricted Horsehead staging database login.');
  const salt=randomBytes(16);
  const hash='scrypt:'+salt.toString('hex')+':'+scryptSync(password,salt,64).toString('hex');
  await sql.begin(async tx=>{
   await tx`lock table public.venue_staff_users in share row exclusive mode`;
   const [existing]=await tx`select exists(select 1 from public.venue_staff_users) as staff,
    exists(select 1 from pms_private.customer) as customers, exists(select 1 from pms_private.reservation) as reservations`;
   if(existing.staff||existing.customers||existing.reservations)throw Error('not_empty_staging');
   await tx`insert into public.venue_staff_users(email,name,role,password_hash) values(${email},${name.trim()},'owner',${hash})`;
  });
  console.log('PASS: first named staging owner created. Bootstrap access remains disabled.');
 }finally{await sql.end({timeout:3});}
}
try{await main();}catch(e){
 const safe=['invalid_input','unexpected_runtime_role','not_empty_staging'];
 console.error('FAIL: '+(safe.includes(e?.message)?e.message:'database connection or provisioning failed')+'. No credential values are printed.');
 process.exitCode=1;
}
