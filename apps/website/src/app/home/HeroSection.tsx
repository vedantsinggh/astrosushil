'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HomeBanner } from '../../../lib/api/server';

const AUTO_PLAY_INTERVAL = 5000;

function BannerLink({
  to,
  children,
  className,
}: {
  to?: string;
  children: React.ReactNode;
  className: string;
}) {
  const href = to || '/';
  return /^https?:\/\//i.test(href) ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  ) : (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

function Heading({ value }: { value?: string | null }) {
  if (!value) return null;
  const words = value.split(' ');
  const accent = words.splice(-2).join(' ');
  return (
    <>
      <span>{words.join(' ')}</span> <span className="text-gold">{accent}</span>
    </>
  );
}

export default function HeroSection({ banners }: { banners: HomeBanner[] }) {
  const [current, setCurrent] = useState(0);
  const [desktop, setDesktop] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const safeBanners = banners.filter((banner) => banner.image || banner.title || banner.subtitle);

  const next = useCallback(
    () => setCurrent((index) => (safeBanners.length ? (index + 1) % safeBanners.length : 0)),
    [safeBanners.length],
  );

  useEffect(() => {
    setDesktop(window.matchMedia('(min-width: 1024px)').matches);
    const media = window.matchMedia('(min-width: 1024px)');
    const change = (event: MediaQueryListEvent) => setDesktop(event.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);

  useEffect(() => {
    if (!safeBanners.length) return;
    timer.current = setInterval(next, AUTO_PLAY_INTERVAL);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [next, safeBanners.length]);

  if (!safeBanners.length) {
    return (
      <section className="relative min-h-[85vh] w-full overflow-hidden" aria-label="Hero loading">
        <img
          src="/Image/hero.webp"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-[#100d42]/70" />
      </section>
    );
  }

  const slide = safeBanners[current] || safeBanners[0];
  return (
    <section
      aria-label="Hero section — Astro Sushil personalized astrology"
      className={`relative w-full overflow-hidden ${desktop ? 'min-h-[75vh]' : 'h-[95vh]'}`}
    >
      <img
        src={desktop ? '/Image/hero.webp' : '/Image/hero.webp'}
        alt=""
        aria-hidden="true"
        fetchPriority="high"
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-[#100D42] via-[#100D42]/60 to-transparent" />
      <div className="relative z-10 mx-auto flex h-full max-w-7xl items-center px-5 py-12">
        <div className="grid w-full grid-cols-1 items-center gap-8 lg:grid-cols-2">
          <div className="space-y-5">
            <p className="text-xl tracking-wide text-white/80">{slide.title}</p>
            <h1 className="text-[32px] font-semibold leading-tight text-white sm:text-[45px]">
              <Heading value={slide.subtitle} />
            </h1>
            <p className="max-w-2xl text-lg leading-relaxed text-white/85">{slide.description}</p>
            <div className="flex flex-wrap gap-4 pt-2">
              {slide.buttons?.map((button, index) =>
                button.text ? (
                  <BannerLink
                    key={`${button.text}-${index}`}
                    to={button.link}
                    className="rounded-xl border border-gold px-6 py-3 text-base font-medium text-white transition-all hover:bg-gold"
                  >
                    {button.text}
                  </BannerLink>
                ) : null,
              )}
            </div>
          </div>
          <div className="flex items-end justify-center lg:justify-end">
            {slide.image ? (
              <img
                src={slide.image}
                alt={slide.title || 'Astro Sushil'}
                width={520}
                height={650}
                className="max-h-[60vh] w-auto object-contain"
              />
            ) : null}
          </div>
        </div>
      </div>
      <div
        className="absolute bottom-7 left-1/2 z-10 flex -translate-x-1/2 gap-2"
        role="group"
        aria-label="Slide navigation"
      >
        {safeBanners.map((banner, index) => (
          <button
            key={banner.id || index}
            type="button"
            onClick={() => setCurrent(index)}
            aria-label={`Go to slide ${index + 1}`}
            aria-pressed={index === current}
            className="h-6 w-6"
          >
            <span
              className="block h-2.5 rounded-full"
              style={{
                width: index === current ? 24 : 8,
                background: index === current ? '#b8912f' : 'rgba(255,255,255,.3)',
              }}
            />
          </button>
        ))}
      </div>
    </section>
  );
}
