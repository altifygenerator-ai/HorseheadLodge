import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OperationsPreview } from './preview';

export const metadata: Metadata = {title:'Operations workspace preview', robots:{index:false,follow:false}};
export const dynamic = 'force-dynamic';
export default function PmsPreviewPage() {
  // Synthetic layout only. No staff identity, real data, or privileged actions.
  // Never enable in production. Real dashboard must use server-side auth.
  if (process.env.HORSEHEAD_PMS_PREVIEW !== 'true' || process.env.VERCEL_ENV === 'production') notFound();
  return <OperationsPreview />;
}
