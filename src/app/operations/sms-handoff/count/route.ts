import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
export const dynamic='force-dynamic';
export async function GET(){
 const staff=await currentStaff();
 if(!staff||staff.email==='bootstrap'||!['owner','manager'].includes(staff.role))return new Response(null,{status:404});
 const headers={'cache-control':'no-store'};
 try{
  const sql=database();
  const [ready]=await sql`select to_regclass('pms_private.sms_handoff_alert') is not null as ready`;
  if(!ready?.ready)return Response.json({installed:false,pending:0},{headers});
  const [row]=await sql`select count(*)::int as pending from pms_private.sms_handoff_alert where acknowledged_at is null`;
  return Response.json({installed:true,pending:row.pending},{headers});
 }catch{return Response.json({installed:false,pending:0},{status:503,headers});}
}
