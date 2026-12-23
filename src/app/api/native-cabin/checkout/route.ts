import { checkoutRequest } from '@/lib/pms/native-cabin-server';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=60;
export async function POST(req:Request){return checkoutRequest(req);}
