'use client';
import { useEffect } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { A11y, Autoplay, Pagination } from 'swiper/modules';
import { useRouter } from 'next/navigation';
import { useConsultationStore } from '../../store/useConsultationStore';
import { useCurrency } from '../../hooks/useCurrency';
type Item = { label: string; price: string | null };
type CardProps = {
  badge?: string;
  title?: string;
  items?: Item[];
  note?: string;
  btnLabel?: string;
  onBook?: () => void;
  featured?: boolean;
};
const labels: Record<string, string> = {
  audio: 'Voice Call',
  video: 'Video Call',
  in_person: 'In-Person',
  message: 'WhatsApp Message',
};
function Card({
  badge,
  title,
  items = [],
  note,
  btnLabel = 'Book Now',
  onBook,
  featured,
}: CardProps): React.JSX.Element {
  return (
    <article
      className={`relative flex h-full flex-col overflow-hidden rounded-2xl border bg-[url('/Image/card-bg.webp')] bg-cover bg-center p-5 ${featured ? 'border-gold/60 shadow-[0_0_32px_rgba(212,175,55,0.22)]' : 'border-white/10'}`}
    >
      <div className="rounded-2xl bg-linear-to-b from-[#2a1a6e] to-[#1a0f4e] p-1">
        <div className="flex h-full flex-col">
          {badge ? (
            <span className="self-start rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] text-white/80">
              {badge}
            </span>
          ) : null}
          <h3 className="mt-2 w-full text-center text-xl font-bold text-gold">{title}</h3>
          <div className="mt-3 flex flex-1 flex-col rounded-lg bg-white/5 px-4 py-2">
            {items.map((item, index) => (
              <div key={`${item.label}-${index}`}>
                <div className="flex items-center justify-between py-1">
                  <span className="text-[13px] font-medium text-white/80">{item.label}</span>
                  <span className="text-sm font-semibold text-white">{item.price}</span>
                </div>
                {index < items.length - 1 ? (
                  <div className="my-2.5 border-t border-dashed border-white/60" />
                ) : null}
              </div>
            ))}
            {note ? (
              <>
                <div className="my-2.5 border-t border-dashed border-white/60" />
                <p className="my-4 text-[12px] leading-relaxed text-white/80">{note}</p>
              </>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onBook}
            className="mt-3 w-full rounded-xl border border-gold py-3 text-sm font-semibold tracking-wide text-white transition-colors hover:bg-gold"
          >
            {btnLabel}
          </button>
        </div>
      </div>
    </article>
  );
}
export default function ConsultationSection(): React.JSX.Element {
  const router = useRouter();
  const { convert } = useCurrency();
  const { consultations, getConsultations, consultationsLoading } = useConsultationStore();
  useEffect(() => {
    void getConsultations();
  }, [getConsultations]);
  const plans = consultations
    .filter((item) => item.isActive)
    .map((item) => ({
      id: String(item._id || item.id),
      title: typeof item.title === 'string' ? item.title : 'Consultation',
      badge: Number(item.responseDays) > 0 ? `On ${item.responseDays} Day` : undefined,
      note:
        typeof item.note === 'string'
          ? item.note
          : typeof item.description === 'string'
            ? item.description
            : undefined,
      featured: item.type === 'special',
      items: Array.isArray(item.modes)
        ? item.modes.map((mode) => {
            const data = mode as Record<string, unknown>;
            const price =
              typeof data.priceWithGst === 'number'
                ? data.priceWithGst
                : typeof data.price === 'number'
                  ? data.price
                  : 0;
            return {
              label: labels[String(data.mode)] || String(data.mode || 'Consultation'),
              price: price > 0 ? convert(price) : '—',
            };
          })
        : [],
    }));
  return (
    <section className="relative w-full overflow-hidden">
      <img
        src="/Image/bg.webp"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="relative z-10 mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20">
        <div className="mb-8 text-center">
          <span className="text-xs font-semibold uppercase tracking-[0.22em] text-primary sm:text-sm">
            Expert Vedic Astrology Consultation
          </span>
          <h2 className="mt-3 text-3xl font-bold leading-tight text-primary sm:text-4xl md:text-5xl">
            Find the Right <span className="text-gold">Consultation</span> for You
          </h2>
          <p className="mx-auto mt-4 max-w-5xl text-sm text-primary md:text-xl">
            Consultation plans offer personalized guidance from expert astrologers based on your queries and
            life concerns. Choose flexible options with customizable durations and pricing.
          </p>
        </div>
        {consultationsLoading ? (
          <p className="py-10 text-center text-sm text-white/50">Loading...</p>
        ) : (
          <Swiper
            modules={[Autoplay, Pagination, A11y]}
            spaceBetween={20}
            loop
            autoplay={{ delay: 3500, disableOnInteraction: false, pauseOnMouseEnter: true }}
            pagination={{ clickable: true }}
            breakpoints={{
              320: { slidesPerView: 1 },
              640: { slidesPerView: 2 },
              1024: { slidesPerView: 3 },
              1280: { slidesPerView: 4 },
            }}
            className="pb-10"
          >
            {plans.map((plan) => (
              <SwiperSlide key={plan.id} className="h-auto">
                <Card {...plan} onBook={() => router.push('/online-consultations/')} />
              </SwiperSlide>
            ))}
          </Swiper>
        )}
      </div>
    </section>
  );
}
