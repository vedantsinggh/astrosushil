'use client';
import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Search, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { useSettingStore } from '../../store/usSettingStore';
import PageHero from '../HeroPage';
import BlogCard, { type BlogItem } from './BlogCard';
import Pagination from '../Pagination';
const ALL = 'All';
const PER_PAGE = 6;
export default function BlogsList(): React.JSX.Element {
  const blogs = useSettingStore((state) => state.blogs) as BlogItem[];
  const loading = useSettingStore((state) => state.loading);
  const fetchBlogs = useSettingStore((state) => state.fetchBlogs);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(ALL);
  const [page, setPage] = useState(1);
  useEffect(() => {
    void fetchBlogs({ limit: 1000 });
  }, [fetchBlogs]);
  const categories = useMemo(
    () => [
      ALL,
      ...Array.from(
        new Set(blogs.map((blog) => blog.category).filter((value): value is string => Boolean(value))),
      ),
    ],
    [blogs],
  );
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return blogs.filter(
      (blog) =>
        (category === ALL || blog.category === category) &&
        (!query ||
          [blog.title, blog.shortDescription, blog.category].some((value) =>
            value?.toLowerCase().includes(query),
          )),
    );
  }, [blogs, category, search]);
  useEffect(() => setPage(1), [search, category]);
  const total = Math.ceil(filtered.length / PER_PAGE);
  const shown = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  return (
    <>
      <PageHero
        title="Astrology Blogs"
        highlight="Blogs"
        subtitle="Learn astrology through practical articles, Kundli guides, horoscope insights, Vastu tips, numerology, and simple Vedic remedies. Every article is written to help you understand astrology in an easy and meaningful way."
        image="/Image/page-hero-bg.webp"
        breadcrumbs={[{ label: 'Blog', href: '/blog/' }]}
      />
      <main className="w-full bg-white">
        <div className="max-w-7xl mx-auto px-5 sm:px-10 py-10 sm:py-14">
          <div className="flex flex-col sm:flex-row gap-4 mb-8 items-start sm:items-center justify-between">
            <div className="flex flex-wrap gap-2">
              {categories.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setCategory(value)}
                  className={`px-4 py-1.5 rounded-full text-sm font-medium ${category === value ? 'bg-gold text-white' : 'bg-primary text-white'}`}
                >
                  {value}
                </button>
              ))}
            </div>
            <div className="relative w-full max-w-xs sm:max-w-sm">
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search blogs…"
                aria-label="Search blogs"
                className="w-full pl-4 pr-11 py-2.5 rounded-full border-2 border-primary bg-white text-black text-sm"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear"
                  className="absolute right-px top-1/2 -translate-y-1/2 bg-primary rounded-full p-3.5 text-white"
                >
                  <X size={15} />
                </button>
              ) : (
                <Search className="absolute right-3 top-3 text-primary" size={16} />
              )}
            </div>
          </div>
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="h-64 rounded-2xl border animate-pulse bg-black/5" />
              ))}
            </div>
          ) : shown.length ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {shown.map((blog) => (
                <BlogCard key={blog._id || blog.slug} item={blog} />
              ))}
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col items-center py-24 gap-4"
            >
              <BookOpen size={28} className="text-primary/50" />
              <p className="font-heading text-black/50 text-lg">No articles found</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategory(ALL);
                }}
                className="px-5 py-2 rounded-xl bg-primary text-white"
              >
                Clear filters
              </button>
            </motion.div>
          )}
          {!loading && total > 1 && (
            <div className="mt-10">
              <Pagination
                current={page}
                total={total}
                onChange={(value) => {
                  setPage(value);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </div>
          )}
        </div>
      </main>
    </>
  );
}
