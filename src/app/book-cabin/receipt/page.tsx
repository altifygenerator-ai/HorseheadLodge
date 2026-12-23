import {notFound} from 'next/navigation';
import {nativeCabinConfig} from '@/lib/pms/native-cabin.mjs';
import Receipt from './Receipt';
export const dynamic='force-dynamic';
export const metadata={title:'Cabin booking test receipt',robots:{index:false,follow:false},referrer:'no-referrer'};
export default function Page(){if(!nativeCabinConfig(process.env))notFound();return <Receipt/>;}
