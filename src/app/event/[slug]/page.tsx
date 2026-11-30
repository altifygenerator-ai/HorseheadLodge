import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { archivedEvents } from '@/lib/legacy-content';
import { SITE } from '@/lib/content';

type Props = { params: Promise<{slug:string}> };
export const dynamicParams = false;

export function generateStaticParams() {
  return archivedEvents.map(event => ({ slug: event.slug }));
}

export async function generateMetadata({params}: Props): Promise<Metadata> {
  const { slug } = await params;
  const event = archivedEvents.find(item => item.slug === slug);
  return event ? { title: 'Archived event date', alternates: { canonical: '/event/' + slug },
    robots: { index: false, follow: true } } : {};
}

const day = (stamp: string) => new Intl.DateTimeFormat('en-US', {
  dateStyle: 'long', timeZone: 'UTC',
}).format(new Date(stamp.slice(0, 10)));

export default async function ArchivedEvent({params}: Props) {
  const { slug } = await params;
  const event = archivedEvents.find(item => item.slug === slug);
  if (!event) notFound();
  return <section className="content-width venue-tool">
    <p className="section-label">Event date archive</p>
    <h1>{day(event.start)}{event.start.slice(0,10) !== event.end.slice(0,10) && ' to ' + day(event.end)}</h1>
    <p>This date was listed on our previous calendar. Check the current calendar for open dates and rates.</p>
    <a href={SITE.dates} className="button button-dark">Browse available dates</a>
  </section>;
}
