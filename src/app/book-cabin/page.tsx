import {turnstilePublic} from '@/lib/venue/turnstile.mjs';
import {notFound} from 'next/navigation';
import {nativeCabinConfig} from '@/lib/pms/native-cabin.mjs';
import CabinBooking from './CabinBooking';
export const dynamic='force-dynamic';
export const metadata={title:'Cabin booking test',robots:{index:false,follow:false},referrer:'no-referrer'};
export default function CabinPage(){if(!nativeCabinConfig(process.env))notFound();return <CabinBooking turnstile={turnstilePublic(process.env)}/>;}
