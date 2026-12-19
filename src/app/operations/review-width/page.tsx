import {currentStaff} from '@/lib/venue/access';
import {notFound} from 'next/navigation';
export default async function Widths(){
 if(process.env.VERCEL_ENV!=='preview'||(await currentStaff())?.role!=='owner')notFound();
 const pages=['','/calendar','/stays','?tab=invoices','?tab=events','?tab=tours','?tab=results','/team','?tab=history','?tab=inquiries','?tab=tools','/channels','/setup','/archive','/integrations','/integrations/outlook'];
 return <section><h1>Layout review</h1>{pages.map(p=><p key={p}>{p||'Overview'} {['phone','tablet'].map(w=><a key={w} href={'/operations'+p+(p.includes('?')?'&':'?')+'layout='+w}> {w} </a>)}</p>)}</section>
}
