'use client';
import Link from 'next/link';
import { ArrowRight, Calendar, Clock } from 'lucide-react';
export interface BlogItem {
  _id?: string;
  slug?: string;
  title?: string;
  content?: string;
  shortDescription?: string;
  readTime?: string;
  publishedAt?: string;
  createdAt?: string;
  date?: string;
  thumbnail?: { url?: string };
  image?: { url?: string };
  category?: string;
}
const stripHtml = (html: unknown): string => {
  if (!html) return '';
  if (typeof window === 'undefined')
    return String(html)
      .replace(/<[^>]*>/g, ' ')
      .trim();
  return new DOMParser().parseFromString(String(html), 'text/html').body.textContent || '';
};
const readTime = (content: unknown): string =>
  `${Math.max(1, Math.ceil(stripHtml(content).trim().split(/\s+/).filter(Boolean).length / 200))} min read`;
const formatDate = (date: unknown): string =>
  date
    ? new Date(String(date)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : '';
export default function BlogCard({ item }: { item: BlogItem }): React.JSX.Element {
  const image = item.thumbnail?.url || item.image?.url || '/Image/blog-placeholder.webp';
  const date = item.publishedAt || item.createdAt || item.date;
  const slug = item.slug || '';
  return (
    <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden flex flex-col h-full">
      <div className="w-full overflow-hidden rounded-t-2xl">
        <img
          src={image}
          className="w-full h-36 object-cover"
          alt={item.title || 'Astrology blog'}
          loading="lazy"
          onError={(event) => {
            event.currentTarget.src = '/Image/blog-placeholder.webp';
          }}
        />
      </div>
      <div className="flex flex-col flex-1 p-5 pt-4">
        <div className="flex items-center justify-between text-[13px] font-medium text-gold mb-3">
          <span className="flex items-center gap-1.5">
            <Clock size={13} />
            {item.readTime || readTime(item.content)}
          </span>
          <span className="flex items-center gap-1.5">
            <Calendar size={13} />
            {formatDate(date)}
          </span>
        </div>
        <Link href={`/${slug}/`}>
          <h3 className="font-bold text-[17px] leading-snug text-primary underline underline-offset-4 line-clamp-3 hover:opacity-80 transition-opacity cursor-pointer mb-3">
            {item.title}
          </h3>
        </Link>
        <p className="text-[13px] leading-relaxed text-gray-500 line-clamp-2 flex-1">
          {item.shortDescription || stripHtml(item.content)}
        </p>
        <div className="mt-auto -mx-5 -mb-5 pt-4">
          <Link
            href={`/${slug}/`}
            className="group inline-flex items-center gap-2 bg-primary text-white pl-6 pr-2 py-1 rounded-r-3xl text-[14px] font-semibold"
          >
            <span>Read More</span>
            <span className="h-full p-2 rounded-full group-hover:bg-gold">
              <ArrowRight size={20} />
            </span>
            <span className="sr-only"> about {item.title}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
