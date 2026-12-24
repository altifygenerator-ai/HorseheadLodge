import type { Metadata } from 'next';
import Link from 'next/link';
import { PageIntro } from '@/components/Shared';
import { archivedPosts } from '@/lib/legacy-content';

export const metadata: Metadata = {
  title: 'Stories & Wedding Ideas from Horsehead Lake Lodge',
  description: 'Real celebrations, wedding advice and planning stories from Horsehead Lake Lodge in Clarksville, Arkansas.',
  alternates: { canonical: '/blog' },
};

export default function Blog() {
  const [latest, ...posts] = archivedPosts();
  return <>
    <PageIntro label="From the lodge" title="Horsehead Lake Lodge blog"
      lead="Real celebrations and practical wedding planning notes from Horsehead Lake Lodge." />
    <section className="content-width section-spacing legacy-blog">
      <article className="legacy-blog-feature">
        <h2><Link href={'/' + latest.slug}>{latest.title}</Link></h2>
        <p>{latest.summary}</p>
        <Link className="text-link" href={'/' + latest.slug}>Read the story</Link>
      </article>
      <h2>From the archive</h2>
      <ul>{posts.map(post => <li key={post.slug}><Link href={'/' + post.slug}>{post.title}</Link></li>)}</ul>
    </section>
  </>;
}
