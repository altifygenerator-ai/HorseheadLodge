import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { archivedPosts } from '@/lib/legacy-content';

type Props = { params: Promise<{article:string}> };
export const dynamicParams = false;

export function generateStaticParams() {
  return archivedPosts().map(post => ({ article: post.slug }));
}

export async function generateMetadata({params}: Props): Promise<Metadata> {
  const { article } = await params;
  const post = archivedPosts().find(item => item.slug === article);
  if (!post) return {};
  return { title: post.title, description: post.summary, alternates: { canonical: '/' + post.slug } };
}

export default async function ArchivedArticle({params}: Props) {
  const { article } = await params;
  const post = archivedPosts().find(item => item.slug === article);
  if (!post) notFound();
  return <article className="content-width venue-tool legacy-article">
    <Link href="/blog" className="text-link">Back to the blog</Link>
    <h1>{post.title}</h1>
    <time dateTime={post.published}>{new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(post.published))}</time>
    <div className="legacy-article-body" dangerouslySetInnerHTML={{ __html: post.body }} />
  </article>;
}
