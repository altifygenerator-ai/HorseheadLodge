import {currentStaff} from '@/lib/venue/access';
import {notFound} from 'next/navigation';
export default async function Widths({searchParams}:{searchParams:Promise<{page?:string;w?:string}>}){
 if(process.env.VERCEL_ENV!=='preview'||(await currentStaff())?.role!=='owner')notFound();
 const {page,w}=await searchParams;
 const pages=['','/calendar','/stays','?tab=invoices','?tab=events','?tab=tours','?tab=results','/team','?tab=history','?tab=inquiries','?tab=tools','/channels','/setup','/archive','/integrations','/integrations/outlook'];
 return <section><h1>Layout review</h1>{pages.map((p,i)=><a key={p} href={'?w='+w+'&page='+i}>{p||'Home'} </a>)}<iframe title="Staff layout" width={w==='tablet'?800:390} height={820} style={{display:'block',border:0}} src={'/operations'+(pages[Number(page)]||'')}/></section>
}
