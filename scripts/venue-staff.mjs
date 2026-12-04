import { randomBytes, scryptSync } from 'node:crypto';
import postgres from 'postgres';
const [action,emailRaw,role,name]=process.argv.slice(2);
const email=emailRaw?.trim().toLowerCase();
if(!process.env.DATABASE_URL||!['provision','disable'].includes(action)||!email||!/^\S+@\S+\.\S+$/.test(email)||email.length>254)throw Error('Usage: venue:staff -- provision email role "Name" (password from stdin) OR disable email');
const sql=postgres(process.env.DATABASE_URL,{max:1,prepare:false});
try {
  if(action==='disable') {
    const [row]=await sql`update venue_staff_users set enabled=false,session_version=session_version+1 where email=${email} returning email`;
    if(!row)throw Error('No such staff account.');
  } else {
    if(!['owner','manager','staff'].includes(role)||!name||name.length>120)throw Error('Use owner, manager or staff and a display name.');
    if(process.stdin.isTTY)throw Error('Pipe a secret from a trusted password manager or a hidden terminal prompt; never pass it as an argument.');
    let password='';for await(const c of process.stdin)password+=c;
    password=password.replace(/\r?\n$/,'');
    if(password.length<14||password.length>256)throw Error('Use a unique password of 14–256 characters.');
    const salt=randomBytes(16);const hash='scrypt:'+salt.toString('hex')+':'+scryptSync(password,salt,64).toString('hex');
    await sql`insert into venue_staff_users(email,name,role,password_hash) values(${email},${name},${role},${hash})
      on conflict(email) do update set name=excluded.name,role=excluded.role,password_hash=excluded.password_hash,enabled=true,session_version=venue_staff_users.session_version+1`;
  }
  console.log('Staff account '+action+' completed.');
} finally {await sql.end();}
