import { receiveSandboxWebhook } from '@/lib/pms/webhook-intake';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request) { return receiveSandboxWebhook(request,'quickbooks'); }
