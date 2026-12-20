import 'server-only';
const origin='https://jfvogwrrvvgzllnrxkgn.supabase.co';
const admin=()=>process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
const app=()=>process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||process.env.SUPABASE_ANON_KEY;
export const staffAuthReady=()=>process.env.HORSEHEAD_STAFF_AUTH==='supabase'&&!!admin()&&!!app()&&(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL)?.replace(/\/$/,'')===origin;
async function request(path:string,method:string,body:Record<string,unknown>,privileged:boolean){
 const key=privileged?admin():app();
 if(!staffAuthReady()||!key)throw Error('Staff authentication unavailable');
 const result=await fetch(origin+'/auth/v1/'+path,{method,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6500),headers:{'Content-Type':'application/json',apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(body)});
 if(!result.ok)return null;
 return result.json()
}
const valid=(id:string)=>/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
export async function activateAccount(email:string,password:string,prior:string){
 const id=prior.startsWith('supabase:')?prior.slice(9):'';
 if(id&&!valid(id))throw Error('Account unavailable');
 const user=await request(id?'admin/users/'+id:'admin/users',id?'PUT':'POST',id?{password}:{email,password,email_confirm:true},true);
 if(!user||!valid(user.id)||user.email?.toLowerCase()!==email||(id&&user.id!==id))throw Error('Account setup unavailable');
 return 'supabase:'+user.id;
}
export async function checkAccount(email:string,password:string,stored:string){
 const id=stored.slice(9);
 if(!valid(id)||!staffAuthReady())return false;
 const result=await request('token?grant_type=password','POST',{email,password},false);
 if(!result?.access_token)return false;
 const ok=result.user?.id===id&&result.user?.email?.toLowerCase()===email&&!!result.user.email_confirmed_at;
 // The PMS maintains its own short-lived, version-checked session.
 const closed=await fetch(origin+'/auth/v1/logout?scope=local',{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000),headers:{apikey:app()!,Authorization:'Bearer '+result.access_token}});
 return closed.ok&&ok;
}
