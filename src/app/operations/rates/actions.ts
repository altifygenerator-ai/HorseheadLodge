'use server';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {redirect} from 'next/navigation';

function text(form:FormData,key:string){return String(form.get(key)??'').trim();}
function whole(form:FormData,key:string,scale=1){const raw=text(form,key);if(!raw)return null;if(!/^\d+(\.\d{1,2})?$/.test(raw))throw Error('Invalid number');const n=Math.round(Number(raw)*scale);if(!Number.isSafeInteger(n)||n<0||n>1000000||scale===1&&!/^\d+$/.test(raw))throw Error('Invalid number');return n;}
export async function saveRateDraft(form:FormData){
 const actor=await currentStaff();if(!actor||actor.role!=='owner'||actor.email==='bootstrap')throw Error('Owner access required');
 try{
 const val=text(form,'tax_cleaning');
 await database()`select pms_private.native_cabin_draft_save(${actor.email},${text(form,'unit')},${text(form,'start')}::date,${text(form,'end')}::date,
 ${whole(form,'nightly',100)}::int,${whole(form,'cleaning',100)}::int,${whole(form,'capacity')}::int,${whole(form,'tax',100)}::int,
 ${val==='yes'?true:val==='no'?false:null}::boolean,${whole(form,'min')}::int,${whole(form,'max')}::int,${text(form,'policy')||null},${text(form,'extras')||null},
 ${text(form,'reference')},${form.get('verify')==='yes'})`;
 }catch{redirect('/operations/rates?result=invalid');}
 redirect('/operations/rates?result=recorded');
}
