import type { Metadata } from 'next';
import Link from 'next/link';
import { SITE } from '@/lib/content';

export const metadata: Metadata = {
  title: 'Horsehead Event Dates and Tours',
  alternates: { canonical: '/events' },
};

export default function EventsIndex() {
  return <section className="content-width venue-tool">
    <h1>Event dates and tours</h1>
    <p>Find current openings for weddings, group retreats, and private events at Horsehead Lake Lodge.</p>
    <div className="actions">
      <a href={SITE.dates} className="button button-dark">Browse available dates</a>
      <a href={SITE.tour} className="button button-outline">Schedule a tour</a>
      <Link href="/plan-your-event" className="text-link">Plan an event</Link>
    </div>
  </section>;
}
