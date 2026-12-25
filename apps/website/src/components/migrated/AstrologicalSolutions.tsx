'use client';
import { useEffect, useRef } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { A11y, Autoplay, Navigation, Pagination } from 'swiper/modules';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
const SERVICES = [
  {
    icon: '/Image/meetings.png',
    title: 'In-Person Meetings',
    description:
      'Astrosushil deciphers the cosmic forces shaping your destiny and helps you understand change from the root. Through authentic astrological guidance, Astrosushil motivates and supports you on your journey.',
    checks: ['Marriage & Relationship Guidance', 'Career & Business Decisions', 'Legal & Relaxation Timing'],
    btnLabel: 'Book Appointment',
    link: '/online-consultations/?type=special',
  },
  {
    icon: '/Image/watch.png',
    title: 'Wristwatch Analysis',
    description:
      'A detailed wristwatch analysis to align your timepiece with your planetary energies for better results in your daily life and personal growth.',
    checks: ['Personalised timing analysis', 'Planetary energy alignment', 'Enhanced daily productivity'],
    btnLabel: 'Book Appointment',
    link: '/online-consultations/?type=special',
  },
  {
    icon: '/Image/report.png',
    title: 'Reports',
    description:
      'Get a customised report designed using astrological principles to attract positivity and prosperity for your journey.',
    checks: ['Astrological report', 'Brand energy optimisation', 'Business growth alignment'],
    btnLabel: 'Get Now',
    link: '/personalized-astrology-reports',
  },
  {
    icon: '/Image/Service/OnlineVastu.png',
    title: 'Online Consultation',
    description:
      'Receive personalised astrological guidance through an online consultation from anywhere in the world at your convenience.',
    checks: ['Horoscope reading', 'Virtual appointments', 'Detailed birth chart analysis'],
    btnLabel: 'Consult Now',
    link: '/online-consultations',
  },
] as const;
function ServiceCard({ service }: { service: (typeof SERVICES)[number] }): React.JSX.Element {
  return (
    <div className="flex h-full flex-col gap-2 rounded-2xl border border-[#F4EEFF33] bg-black/20 p-6 shadow-lg backdrop-blur-xl">
      <div className="flex h-16 items-center justify-center">
        <img src={service.icon} alt={service.title} loading="lazy" className="h-full w-14 object-contain" />
      </div>
      <h3 className="text-center text-[20px] font-semibold text-gold">{service.title}</h3>
      <p className="line-clamp-3 text-sm leading-relaxed text-white/75">{service.description}</p>
      <ul className="flex flex-1 flex-col gap-2">
        {service.checks.map((check) => (
          <li key={check} className="flex items-start gap-2 text-sm leading-relaxed text-[#f4eeff]">
            <span className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full border border-gold" />
            {check}
          </li>
        ))}
      </ul>
      <Link
        href={service.link}
        className="mt-auto w-full rounded-xl border border-gold py-3.5 text-center text-sm font-semibold tracking-wide text-white transition-colors hover:bg-gold"
      >
        {service.btnLabel}
      </Link>
    </div>
  );
}
export default function AstrologicalSolutions(): React.JSX.Element {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          video.load();
          void video.play().catch(() => undefined);
          observer.disconnect();
        }
      },
      { threshold: 0.1 },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, []);
  return (
    <section className="relative w-full overflow-hidden">
      <video
        ref={videoRef}
        className="absolute inset-0 h-full w-full object-cover"
        muted
        loop
        playsInline
        preload="none"
        poster="/Image/service-poster.webp"
      >
        <source
          src="https://astro-sushil.s3.ap-southeast-2.amazonaws.com/videos/service.webm"
          type="video/webm"
        />
      </video>
      <div className="absolute inset-0 bg-black/40" />
      <div className="relative z-10 mx-auto max-w-7xl px-5 py-16 sm:py-20">
        <div className="relative mb-12 flex flex-col items-center gap-4 text-center sm:mb-14">
          <span className="text-sm font-semibold uppercase tracking-[0.18em] text-[#f4eeff]">
            Services &amp; Solutions Overview
          </span>
          <h2 className="text-3xl font-medium leading-tight text-white sm:text-4xl md:text-5xl">
            Comprehensive <span className="text-gold">Astrological</span> Solutions
          </h2>
          <p className="mt-1 max-w-5xl text-sm leading-relaxed text-[#f4eeff]/75 md:text-xl">
            Astrosushil deciphers the cosmic forces shaping your destiny and offers holistic solutions for
            every sphere of life.
          </p>
          <button
            type="button"
            onClick={() => router.push('/services/')}
            className="rounded-full border border-gold px-5 py-2 text-xs font-medium tracking-wide text-white transition-colors hover:bg-gold"
          >
            View More
          </button>
        </div>
        <Swiper
          modules={[Autoplay, Pagination, Navigation, A11y]}
          spaceBetween={20}
          loop
          autoplay={{ delay: 3500, disableOnInteraction: false, pauseOnMouseEnter: true }}
          pagination={{ clickable: true }}
          navigation
          breakpoints={{ 320: { slidesPerView: 1 }, 640: { slidesPerView: 2 }, 1024: { slidesPerView: 3 } }}
          className="pb-12"
        >
          {SERVICES.map((service) => (
            <SwiperSlide key={service.title} className="h-auto">
              <ServiceCard service={service} />
            </SwiperSlide>
          ))}
        </Swiper>
      </div>
    </section>
  );
}
