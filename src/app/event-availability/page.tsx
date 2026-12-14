import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { entryEnabled } from '@/lib/venue/operations';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Available Event Dates', robots: { index: false } };

export default async function EventAvailability() {
  if (!entryEnabled()) redirect('/plan-your-event');
  return <section className="content-width venue-tool">
    <p className="section-label">Horsehead Lake Lodge</p>
    <h1>Available event dates</h1>
    <p>Ask the lodge to confirm your package and hold your preferred date.</p>
    <p>Contact us to confirm available dates and receive a package quote.</p>
    <Link className="button button-dark" href="/event-inquiry">Ask about an event</Link>
  </section>;
}
