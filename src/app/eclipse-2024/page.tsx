import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: '2024 Solar Eclipse at Horsehead Lake Lodge',
  alternates: { canonical: '/eclipse-2024' },
  robots: { index: false, follow: true },
};

export default function EclipseArchive() {
  return <section className="content-width venue-tool">
    <h1>The 2024 solar eclipse at Horsehead</h1>
    <p>Horsehead Lake Lodge hosted a weekend of live music and camping for the April 2024 solar eclipse.</p>
    <p>For current wedding and event openings, see <Link href="/events">event dates and tours</Link>.</p>
  </section>;
}
