import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getBlogBySlug, getSeoPage, siteUrl } from '../../../lib/api/server';

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const [blog, seo] = await Promise.all([getBlogBySlug(slug), getSeoPage(`blog:${slug}`)]);
  const title = seo?.metaTitle || blog?.title || 'Astrology Blog | Astro Sushil';
  const description =
    seo?.metaDescription ||
    blog?.excerpt ||
    blog?.shortDescription ||
    'Astrology insights, Kundli guides and Vedic astrology articles from Astro Sushil.';

  return {
    title,
    description,
    alternates: { canonical: seo?.canonicalUrl || siteUrl(`/${slug}/`) },
    openGraph: { title, description, url: siteUrl(`/${slug}/`), type: 'article' },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export default async function LegacySlugPage({ params }: PageProps) {
  const { slug } = await params;
  const blog = await getBlogBySlug(slug);
  if (!blog) notFound();

  return (
    <main className="min-h-screen bg-white">
      <article className="mx-auto max-w-4xl px-5 py-12 sm:px-8 lg:py-16">
        {blog.thumbnail?.url ? (
          <img
            src={blog.thumbnail.url}
            alt={blog.title}
            className="mb-8 aspect-[16/9] w-full rounded-2xl object-cover"
          />
        ) : null}
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-gold">Astrology Blog</p>
        <h1 className="font-heading text-3xl font-bold leading-tight text-primary sm:text-5xl">
          {blog.title}
        </h1>
        {blog.excerpt || blog.shortDescription ? (
          <p className="mt-5 text-lg leading-relaxed text-gray-600">
            {blog.excerpt || blog.shortDescription}
          </p>
        ) : null}
        {blog.content ? (
          <div
            className="prose prose-lg mt-10 max-w-none text-gray-800"
            dangerouslySetInnerHTML={{ __html: blog.content }}
          />
        ) : null}
      </article>
    </main>
  );
}
