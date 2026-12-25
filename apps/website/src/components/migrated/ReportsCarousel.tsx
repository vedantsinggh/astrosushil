'use client';
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Breadcrumb } from '../HeroPage';
import { REPORT_CATALOG_META } from '../../data/reportCatalogMeta';
type ReportMeta = (typeof REPORT_CATALOG_META)[number];
const SLIDES: ReportMeta[] = [...REPORT_CATALOG_META, ...REPORT_CATALOG_META];
export default function ReportsCarousel(): React.JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      const wrap = wrapRef.current;
      const track = trackRef.current;
      if (wrap && track) {
        const center = wrap.getBoundingClientRect().left + wrap.getBoundingClientRect().width / 2;
        track.querySelectorAll<HTMLElement>('[data-slide]').forEach((slide) => {
          const rect = slide.getBoundingClientRect();
          const norm = Math.max(0, 1 - Math.abs(rect.left + rect.width / 2 - center) / 280);
          slide.style.transform = `scale(${(0.86 + norm * 0.18).toFixed(3)})`;
        });
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);
  return (
    <section
      className="relative overflow-hidden bg-cover bg-center bg-no-repeat pt-12"
      style={{
        backgroundImage:
          "linear-gradient(rgba(16,13,66,0.72), rgba(16,13,66,0.84)), url('/Image/reports-bg.webp')",
      }}
    >
      <div className="relative z-10 mx-auto max-w-5xl px-5 text-center">
        <h1 className="mb-4 text-3xl font-bold leading-tight text-white md:text-5xl">
          Life Path &amp; <span className="text-gold">Destiny Reports</span>
        </h1>
        <p className="mx-auto mb-2 max-w-3xl text-base text-white/85 md:text-lg">
          Discover detailed insights into your life journey, relationships, career, and planetary
          transits—crafted deterministically from your exact birth chart.
        </p>
      </div>
      <div ref={wrapRef} className="relative z-10 overflow-hidden py-8">
        <div
          ref={trackRef}
          className="flex w-max items-center gap-6"
          style={{ animation: 'scrollLeft 46s linear infinite' }}
          onMouseEnter={(event) => {
            event.currentTarget.style.animationPlayState = 'paused';
          }}
          onMouseLeave={(event) => {
            event.currentTarget.style.animationPlayState = 'running';
          }}
        >
          {SLIDES.map((item, index) => (
            <button
              key={`${item.key}-${index}`}
              type="button"
              data-slide
              onClick={() => router.push(`/personalized-astrology-reports/${item.slug}/`)}
              className="group relative aspect-[210/297] w-48 shrink-0 overflow-hidden rounded-2xl shadow-2xl sm:w-52"
              style={{ border: `1.5px solid ${item.borderTint}`, background: item.jewelSurface }}
              aria-label={`View ${item.title}`}
            >
              <img
                src={item.coverImage}
                alt={item.title}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/90 p-3 text-left">
                <span
                  className="mb-1 inline-block rounded-full px-2 py-0.5 text-[9.5px] font-semibold uppercase"
                  style={{ backgroundColor: `${item.accent}24`, color: item.accent }}
                >
                  {item.badgeLabel}
                </span>
                <p className="line-clamp-2 text-xs font-semibold leading-snug text-white">{item.title}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
      <div className="relative z-10 mx-auto max-w-7xl px-5">
        <div className="max-w-max rounded-tr-3xl bg-white/5 px-3 py-3 backdrop-blur-sm">
          <Breadcrumb
            crumbs={[
              { label: 'Home', href: '/' },
              { label: 'Reports', href: '/personalized-astrology-reports' },
            ]}
          />
        </div>
      </div>
      <style>
        {'@keyframes scrollLeft { from { transform: translateX(0); } to { transform: translateX(-50%); } }'}
      </style>
    </section>
  );
}
