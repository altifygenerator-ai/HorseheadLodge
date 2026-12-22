import {productionDesk} from '@/lib/venue/access';
import {staffAuthReady} from '@/lib/venue/staff-auth';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {redirect} from 'next/navigation';
import Issue from './Issue';
import {activate,revoke,inviteOlivia} from './actions';
export const dynamic='force-dynamic';
export const metadata={title:'Staff access',robots:{index:false,follow:false}};
export default async function Setup({searchParams}:{searchParams:Promise<{error?:string;invited?:string}>}){
 if((!productionDesk()&&(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')))redirect('/operations');
 const s=await currentStaff(),owner=s?.role==='owner'&&s.email!=='bootstrap';
 const members=owner?await database()`select u.name,u.email,u.role,u.enabled,i.expires_at>now() and i.digest is not null as issued from pms_private.preview_invite i join venue_staff_users u using(email) order by u.name`:[];
 return <section className="content-width venue-tool" style={{paddingBlock:50}}><a href="/operations">← Operations</a><h1>Staff access</h1>
 {owner?<><p>{staffAuthReady()?'Supabase Auth selected for activation.':'Staff passwords are managed by the lodge desk.'} Set the initial password here or issue a one-time setup code valid for 24 hours. To recover access, revoke the current session and issue a new code. Manual codes are not emailed.</p>
 {(await searchParams).error&&<p role="alert">Setup failed. Check account status and matching passwords.</p>}
 {(await searchParams).invited&&<p role="status">Outlook accepted the invitation. Access starts when Olivia sets her password.</p>}
 {members.map(m=><article key={m.email}><h2>{m.name} · {m.name.startsWith('Scott')?'Business owner':'Venue team'} (manager access)</h2><p>{m.email} · {m.enabled?'Active':m.issued?'Setup pending':'Awaiting setup'}</p>
 {!m.enabled&&<form className="venue-form" action={activate}><input type="hidden" name="direct" value="yes"/><input type="hidden" name="email" value={m.email}/><label>Initial password (14–128 characters)<input name="password" type="password" autoComplete="new-password" required minLength={14} maxLength={128}/></label><label>Repeat password<input name="repeat" type="password" required autoComplete="new-password"/></label><button>Set password and enable login</button></form>}
 {productionDesk()&&!m.enabled&&!m.issued&&m.email==='olivia@horseheadlakelodge.com'&&<form action={inviteOlivia}><button>Email Olivia a setup code</button></form>}
 {!m.enabled&&<Issue email={m.email}/>}<form action={revoke}><input type="hidden" name="email" value={m.email}/><button>Revoke access and codes</button></form></article>)}</>:
 <form className="venue-form" action={activate}>{(await searchParams).error&&<p role="alert">Check your email, code and matching passwords.</p>}
 <label>Work email<input required type="email" name="email"/></label><label>One-time code<input name="code" type="password" autoComplete="one-time-code" required/></label>
 <label>New password (14–128 characters)<input type="password" autoComplete="new-password" required minLength={14} maxLength={128} name="password"/></label>
 <label>Repeat password<input type="password" autoComplete="new-password" required name="repeat"/></label><button>Activate staff login</button></form>}</section>
}

