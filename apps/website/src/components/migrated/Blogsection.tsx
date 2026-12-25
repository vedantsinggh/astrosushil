'use client';
import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { Navigation, Pagination, Autoplay } from 'swiper/modules';
import { Swiper, SwiperSlide } from 'swiper/react';
import { useRouter } from 'next/navigation';
import { useSettingStore } from '../../store/usSettingStore';
import BlogCard, { type BlogItem } from './BlogCard';
import 'swiper/css';
import 'swiper/css/navigation';
import 'swiper/css/pagination';
export default function Blogsection(): React.JSX.Element {
  const router = useRouter();
  const blogs = useSettingStore((state) => state.blogs);
  const fetchBlogs = useSettingStore((state) => state.fetchBlogs);
  useEffect(() => {
    void fetchBlogs({ limit: 12 });
  }, [fetchBlogs]);
  return (
    <section className="py-10 bg-no-repeat relative bg-cover bg-center" aria-label="Featured Blogs">
      <img
        src="/Image/bg.webp"
        alt="Background"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover"
      />
      <div className="max-w-7xl mx-auto px-5">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.55 }}
          className="relative flex flex-col items-center text-center gap-4 mb-12"
        >
          <span className="text-xs sm:text-base font-semibold text-primary uppercase tracking-[0.2em]">
            Our Blogs
          </span>
          <h2 className="text-primary text-3xl sm:text-4xl md:text-5xl leading-tight font-bold">
            Latest Astrology <span className="text-gold ml-2">Blogs & Vedic Insights</span>
          </h2>
          <p className="text-black text-sm md:text-xl max-w-5xl px-2">
            Explore our latest astrology blogs covering Kundli analysis, horoscope predictions, Vedic
            remedies, numerology, Vastu, gemstones, zodiac signs, and spiritual guidance. Our articles are
            written to help you understand astrology in a simple and practical way.
          </p>
          <button
            onClick={() => router.push('/blog/')}
            className="bg-primary hover:bg-gold text-white rounded-full px-5 py-2 text-xs font-medium cursor-pointer shadow-lg"
          >
            View More
          </button>
        </motion.div>
        <Swiper
          modules={[Navigation, Pagination, Autoplay]}
          navigation={false}
          pagination={false}
          autoplay={{ delay: 3500, disableOnInteraction: false, pauseOnMouseEnter: true }}
          loop={blogs.length > 4}
          spaceBetween={16}
          breakpoints={{
            0: { slidesPerView: 1 },
            480: { slidesPerView: 2 },
            768: { slidesPerView: 3 },
            1024: { slidesPerView: 4 },
          }}
          className="pb-10"
        >
          {blogs.map((item, index) => (
            <SwiperSlide key={String(item._id || index)} className="h-auto!">
              <BlogCard item={item as BlogItem} />
            </SwiperSlide>
          ))}
        </Swiper>
      </div>
    </section>
  );
}
