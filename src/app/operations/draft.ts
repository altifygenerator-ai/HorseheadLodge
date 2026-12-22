'use server';
import {productionDesk} from '@/lib/venue/access';
import {randomBytes,createHash} from 'node:crypto';
import {redirect} from 'next/navigation';
import {database} from '@/lib/venue/db';
import {currentStaff} from '@/lib/venue/access';
import {previewShadowAllowed} from '@/lib/venue/outlook-shadow';
const live=()=>productionDesk()&&process.env.HHL_ENABLE_INVOICE_POSTING==='true';
export async function checkDraft(f:FormData){
 const s=await currentStaff();
 const draft=String(f.get('draft')),issue=f.get('action')==='issue',item=String(f.get('item')||'');
 if(!s||s.role==='staff'||s.email==='bootstrap'||!/^[-a-f0-9]{36}$/.test(draft)||(issue&&(!live()||f.get('confirm')!=='yes'||!/^\d+$/.test(item))))redirect('/operations');
 const t=randomBytes(32).toString('hex'),sql=database();
 await sql`insert into pms_private.invoice_actions(ticket,draft,actor,action,item) values(${createHash('sha256').update(t).digest('hex')},${draft},${s.email},${issue?'issue':'review'},${item})`;
 const res=await fetch('https://jfvogwrrvvgzllnrxkgn.supabase.co/functions/v1/horsehead-books/invoice',{method:'POST',headers:{'x-hhl-invoice':t},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(28000)}).catch(()=>null);
 redirect('/operations?tab=invoices&'+(res?.ok?'saved=1':'error=books')+'#drafts');
}
export async function draftInvoice(f:FormData){
 const s=await currentStaff();
 if(!s||s.role==='staff'||s.email==='bootstrap'||(!live()&&((!productionDesk()&&(!previewShadowAllowed()||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')))))redirect('/operations');
 const field=(n:string)=>String(f.get(n)||'').trim(),name=field('name'),email=field('email').toLowerCase(),desc=field('desc'),amount=field('amount'),day=field('day'),due=field('due');
 const valid=(d:string)=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
 if(!name||name.length>100||!desc||desc.length>300||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||!/^\d{1,8}(\.\d{1,2})?$/.test(amount)||Number(amount)<=0||!valid(day)||!valid(due))redirect('/operations?tab=invoices&error=invalid');
 const rows=await database()`with added as (insert into pms_private.desk_drafts(author,customer,email,description,service_day,due,amount) values (${s.email},${name},${email},${desc},${day}::date,${due}::date,${amount}::numeric) on conflict do nothing returning id)
 insert into venue_staff_audit(actor,action) select ${s.email},'Saved local invoice draft '||id from added returning id`;
 redirect('/operations?tab=invoices&'+(rows.length?'saved=1':'error=duplicate'));
}
