import { signIn } from '@/lib/venue/access';
export const runtime='nodejs';
export const dynamic='force-dynamic';

function back(location:string){
 return new Response(null,{status:303,headers:{Location:location,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
}
export async function POST(request:Request){
 // Native form submission and a full navigation: no hydration or server-action
 // redirect dependency. Fetch Metadata is browser-controlled. Referrer-Policy
 // no-referrer can cause a null Origin on a same-origin form POST.
 const origin=request.headers.get('origin');
 const site=request.headers.get('sec-fetch-site');
 const url=new URL(request.url);
 const host=request.headers.get('host');
 // NextURL canonicalizes loopback IPs to localhost. Compare the exact
 // browser authority, including the port. Never trust forwarded host lists.
 const local=host==='127.0.0.1:'+url.port && ['localhost','127.0.0.1'].includes(url.hostname)
   && url.protocol==='http:' && !process.env.VERCEL;
 const expected=local?'http://'+host:process.env.VERCEL==='1'?'https://'+host:url.origin;
 const sameOrigin=!!host && origin===expected && (local||process.env.VERCEL==='1'||host===url.host);
 if((site&&site!=='same-origin')||(!sameOrigin&&!(site==='same-origin'&&(!origin||origin==='null'))))
  return new Response(null,{status:403,headers:{'Cache-Control':'no-store'}});
 if(!request.headers.get('content-type')?.split(';')[0].trim().toLowerCase().match(/^application\/x-www-form-urlencoded$/))
  return new Response(null,{status:415});
 if(Number(request.headers.get('content-length')??0)>8192)return new Response(null,{status:413});
 try{
  const reader=request.body?.getReader();
  if(!reader)return new Response(null,{status:400});
  let size=0;
  const chunks:Uint8Array[]=[];
  try{
   while(true){
    const part=await reader.read();
    if(part.done)break;
    size+=part.value.byteLength;
    if(size>8192){await reader.cancel();return new Response(null,{status:413});}
    chunks.push(part.value);
   }
  }finally{reader.releaseLock();}
  const form=new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  if(form.getAll('secret').length!==1||form.getAll('email').length>1)return new Response(null,{status:400});
  const email=String(form.get('email')??'').trim();
  const password=String(form.get('secret')??'');
  if(!await signIn(password,email))return back('/operations?error=login');
  return back('/operations');
  }catch(error){
  const code=String((error as {code?:string})?.code||'');
  console.error('Horsehead staff login unavailable', ['28P01','28000','3D000','42501','42P01','ENOTFOUND','ECONNRESET','ECONNREFUSED','CONNECT_TIMEOUT','ERR_INVALID_URL','ETIMEDOUT','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE'].includes(code)?code:'other');
  return back('/operations?error=unavailable');
 }
}
