'use client';
import { useEffect, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { A11y, Autoplay, Navigation, Pagination } from 'swiper/modules';
import { useSettingStore } from '../../store/usSettingStore';
type Testimonial = {
  _id?: string;
  image?: string;
  name?: string;
  rating?: number;
  message?: string;
  designation?: string;
};
function Stars({ count = 5 }: { count?: number }): React.JSX.Element {
  return (
    <div className="flex items-center gap-0.5" role="img" aria-label={`${count} out of 5 stars`}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          size={16}
          className={index < count ? 'text-gold' : 'text-black/20'}
          fill={index < count ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}
function Card({ testimonial }: { testimonial: Testimonial }): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (ref.current) setTruncated(ref.current.scrollHeight > ref.current.clientHeight);
  }, [testimonial.message]);
  return (
    <article className="relative flex h-full flex-col gap-4 overflow-visible rounded-2xl border border-black/10 bg-white px-6 pb-6 pt-12 sm:px-7">
      {testimonial.image ? (
        <div className="absolute -top-6 left-6 z-10 rounded-full bg-white">
          <img
            src={testimonial.image}
            alt={testimonial.name || 'Client'}
            loading="lazy"
            width={64}
            height={64}
            className="h-14 w-14 rounded-full object-cover ring-4 ring-white shadow-md sm:h-16 sm:w-16"
          />
        </div>
      ) : (
        <div className="absolute -top-6 left-6 z-10 flex h-14 w-14 items-center justify-center rounded-full bg-gray-200 text-2xl font-semibold text-gray-700 ring-4 ring-white shadow-md sm:h-16 sm:w-16">
          {testimonial.name?.trim().charAt(0).toUpperCase() || '?'}
        </div>
      )}
      <div className="flex justify-end">
        <Stars count={testimonial.rating} />
      </div>
      <div className="flex flex-1 flex-col items-start">
        <p
          ref={ref}
          className={`text-sm leading-relaxed text-black/65 sm:text-[0.9rem] ${expanded ? '' : 'line-clamp-3'}`}
        >
          {testimonial.message}
        </p>
        {truncated ? (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="mt-2 text-xs font-semibold text-primary hover:underline"
          >
            {expanded ? 'Read Less' : 'Read More'}
          </button>
        ) : null}
      </div>
      <div className="border-t border-black/10 pt-2">
        <p className="text-sm font-bold leading-tight text-primary">{testimonial.name}</p>
        <p className="mt-0.5 text-xs text-black/45">{testimonial.designation}</p>
      </div>
    </article>
  );
}
export default function TestimonialsSection(): React.JSX.Element {
  const { testimonials, loading, fetchTestimonials } = useSettingStore();
  useEffect(() => {
    void fetchTestimonials({ page: 'home', isActive: true });
  }, [fetchTestimonials]);
  const items = (testimonials || []) as Testimonial[];
  return (
    <section className="w-full overflow-hidden bg-secondary/20 py-6 sm:py-10 lg:py-14">
      <div className="mx-auto max-w-7xl overflow-visible px-5">
        <div className="mb-14 flex flex-col items-center gap-4 text-center sm:mb-16">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary sm:text-base">
            Our Testimonials
          </p>
          <h2 className="font-heading text-3xl leading-tight text-primary sm:text-4xl lg:text-5xl">
            What Our <span className="text-gold">Clients Say</span>
          </h2>
          <p className="max-w-5xl text-sm text-black sm:text-xl">
            Our testimonials reflect the real experiences of users who have found clarity and guidance through
            our astrology platform.
          </p>
        </div>
        <Swiper
          modules={[Autoplay, Pagination, Navigation, A11y]}
          spaceBetween={20}
          loop
          autoplay={{ delay: 3500, disableOnInteraction: false, pauseOnMouseEnter: true }}
          breakpoints={{
            0: { slidesPerView: 1, spaceBetween: 16 },
            480: { slidesPerView: 2, spaceBetween: 16 },
            768: { slidesPerView: 3, spaceBetween: 20 },
            1024: { slidesPerView: 3, spaceBetween: 20 },
          }}
          pagination={{ clickable: true }}
          navigation
          a11y={{ prevSlideMessage: 'Previous slide', nextSlideMessage: 'Next slide' }}
          className="w-full overflow-visible pb-16"
        >
          {!loading &&
            items.map((item, index) => (
              <SwiperSlide key={item._id || index} className="h-auto pt-6 pb-10">
                <Card testimonial={item} />
              </SwiperSlide>
            ))}
        </Swiper>
      </div>
    </section>
  );
}
