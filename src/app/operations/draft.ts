'use server';
import {redirect} from 'next/navigation';
import {database} from '@/lib/venue/db';
import {currentStaff} from '@/lib/venue/access';
import {previewShadowAllowed} from '@/lib/venue/outlook-shadow';
export async function draftInvoice(f:FormData){
 const s=await currentStaff();
 if(!s||s.role==='staff'||s.email==='bootstrap'||!previewShadowAllowed()||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')redirect('/operations');
 const field=(n:string)=>String(f.get(n)||'').trim(),name=field('name'),email=field('email').toLowerCase(),desc=field('desc'),amount=field('amount'),day=field('day'),due=field('due');
 const valid=(d:string)=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
 if(!name||name.length>100||!desc||desc.length>300||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||!/^\d{1,8}(\.\d{1,2})?$/.test(amount)||Number(amount)<=0||!valid(day)||!valid(due))redirect('/operations?tab=invoices&error=invalid');
 const rows=await database()`with added as (insert into pms_private.desk_drafts(author,customer,email,description,service_day,due,amount) values (${s.email},${name},${email},${desc},${day}::date,${due}::date,${amount}::numeric) on conflict do nothing returning id)
 insert into venue_staff_audit(actor,action) select ${s.email},'Saved local invoice draft '||id from added returning id`;
 redirect('/operations?tab=invoices&'+(rows.length?'saved=1':'error=duplicate'));
}
