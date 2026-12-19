'use server';
import {redirect} from 'next/navigation';
import {database} from '@/lib/venue/db';
import {currentStaff} from '@/lib/venue/access';
import {previewShadowAllowed,previewShadowStart} from '@/lib/venue/outlook-shadow';
import {archivedReplies} from '@/lib/venue/graph';
export async function checkConversation(f:FormData){
 const staff=await currentStaff();
 if(!staff||staff.role==='staff'||staff.email==='bootstrap'||!previewShadowAllowed()||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration'||!await previewShadowStart())redirect('/operations');
 const sql=database(),key=String(f.get('key')||'');
 const [match]=await sql`select thread from pms_private.desk_threads where md5(thread)=${key} limit 1`;
 if(!match)redirect('/operations?tab=history&error=missing');
 const thread=match.thread;
 try{
 for(const folder of ['sentitems','inbox'] as const){
  const replies=await archivedReplies(folder,thread);
  for(const m of replies){
   if(m.isDraft||!m.id||!Number.isFinite(Date.parse(m.receivedDateTime)))continue;
   await sql`insert into pms_private.outlook_history(message_id,folder,thread_id,internet_id,received_at,sender,subject,body_text,has_attachments)
    values(${m.id},${folder},${thread},${m.internetMessageId??null},${new Date(m.receivedDateTime)},${m.from?.emailAddress?.address??null},${m.subject??null},${m.body?.content??null},${m.hasAttachments??null}) on conflict(message_id) do nothing`;
  }
 }
 await sql`insert into pms_private.desk_reply_cursor(thread,checked_at) values(${thread},now()) on conflict(thread) do update set checked_at=excluded.checked_at`;
 }catch{redirect('/operations?tab=history&error=mail')}
 redirect('/operations?tab=history&conversation='+encodeURIComponent(key));
}
