'use client';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Clock, Search, X } from 'lucide-react';
import { motion, type Variants } from 'framer-motion';
import { useRouter } from 'next/navigation';
import PageHero from '../HeroPage';
import Pagination from '../Pagination';
import { useCourseStore } from '../../store/courseStore';
import { useCurrency } from '../../hooks/useCurrency';
type Course = Record<string, unknown>;
const record = (value: unknown): Course => (value && typeof value === 'object' ? (value as Course) : {});
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value || 0));
function CourseCard({ course }: { course: Course }): React.JSX.Element {
  const { convert } = useCurrency();
  const link = text(course.redirectUrl);
  const open = () => {
    if (link) window.open(link, '_blank', 'noopener,noreferrer');
  };
  return (
    <div className="group flex flex-col overflow-hidden rounded-2xl border border-[#F4EEFF33] bg-white shadow-md w-full h-full">
      <div className="relative overflow-hidden aspect-video w-full bg-gray-100">
        {text(course.thumbnail) ? (
          <img
            src={text(course.thumbnail)}
            alt={text(course.title) || 'Course'}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="h-full w-full bg-primary/20 flex items-center justify-center">
            <span className="text-secondary text-sm">No image</span>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-3 p-4 flex-1">
        <div className="flex items-center gap-0.5">
          {Array.from({ length: 5 }).map((_, index) => (
            <span
              key={index}
              className={index < Math.floor(num(course.rating) || 5) ? 'text-gold' : 'text-gray-300'}
            >
              ★
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={open}
          className="text-left text-primary font-semibold text-base leading-snug line-clamp-2"
        >
          {text(course.title) || 'Course Title'}
        </button>
        {text(course.shortDescription) && (
          <p className="text-gray-600 text-sm leading-relaxed line-clamp-3">
            {text(course.shortDescription)}
          </p>
        )}
        {num(course.totalDurationMinutes) > 0 && (
          <div className="flex items-center gap-1.5 text-sm text-gray-500">
            <Clock size={16} />
            Duration : {num(course.totalDurationMinutes)} minutes
          </div>
        )}
        <div className="mt-auto flex items-baseline gap-3 pt-1">
          {Boolean(course.isFree) && num(course.price) <= 0 ? (
            <span className="text-black font-semibold">Free</span>
          ) : (
            <>
              {num(course.originalPrice) > 0 && (
                <span className="text-gray-400 text-sm line-through">
                  {convert(num(course.originalPrice))}
                </span>
              )}
              {num(course.price) > 0 && (
                <span className="text-black font-semibold">{convert(num(course.price))}</span>
              )}
            </>
          )}
        </div>
        <span className="text-black/35 text-[10.5px]">Exclusive of GST</span>
      </div>
      <button
        type="button"
        onClick={open}
        className="group w-1/2 cursor-pointer mt-2 flex items-center justify-between rounded-r-full bg-primary pl-5 pr-2 py-2 text-sm font-semibold text-white"
      >
        <span>Book Now</span>
        <span className="p-2 rounded-full group-hover:bg-gold">
          <ArrowRight size={20} />
        </span>
      </button>
    </div>
  );
}
export default function CoursesList(): React.JSX.Element {
  const courses = useCourseStore((state) => state.courses) as Course[];
  const loading = useCourseStore((state) => state.loading);
  const getCourses = useCourseStore((state) => state.getCourses);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    void getCourses({ limit: 200 });
  }, [getCourses]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return courses.filter(
      (course) =>
        !query ||
        [course.title, course.shortDescription, course.category].some((value) =>
          text(value).toLowerCase().includes(query),
        ),
    );
  }, [courses, search]);
  const total = Math.max(1, Math.ceil(filtered.length / 8));
  const shown = filtered.slice((page - 1) * 8, page * 8);
  return (
    <>
      <PageHero
        title="Online Astrology Courses"
        highlight="Courses"
        subtitle="Master Vedic astrology through structured online courses. Learn Kundli reading, prediction techniques, and practical applications."
        breadcrumbs={[
          { label: 'Home', href: '/' },
          { label: 'Courses', href: '/courses/' },
        ]}
      />
      <main className="w-full bg-white">
        <div className="max-w-7xl mx-auto px-5 py-10">
          <div className="flex justify-end mb-8">
            <div className="relative w-full sm:max-w-sm">
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search courses…"
                aria-label="Search courses"
                className="w-full pl-4 pr-11 py-2.5 rounded-full border-2 border-primary bg-white text-black text-sm"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear"
                  className="absolute right-px top-1/2 -translate-y-1/2 bg-primary p-3 text-white rounded-full"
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
              {Array.from({ length: 8 }).map((_, index) => (
                <div key={index} className="h-64 rounded-2xl bg-black/5 animate-pulse" />
              ))}
            </div>
          ) : shown.length ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
            >
              {shown.map((course, index) => (
                <CourseCard key={text(course._id) || index} course={course} />
              ))}
            </motion.div>
          ) : (
            <div className="flex flex-col items-center py-24 gap-4">
              <BookOpen size={28} className="text-primary/50" />
              <p className="text-black/50 text-xl">No courses found</p>
            </div>
          )}
          {!loading && total > 1 && (
            <div className="mt-10">
              <Pagination current={page} total={total} onChange={setPage} />
            </div>
          )}
        </div>
      </main>
    </>
  );
}
