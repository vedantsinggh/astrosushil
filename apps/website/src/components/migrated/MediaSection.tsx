'use client';
import { useEffect, useState } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { A11y, Autoplay, Navigation } from 'swiper/modules';
import { Play } from 'lucide-react';
import { useSettingStore } from '../../store/usSettingStore';
import 'swiper/css';
type MediaItem = Record<string, unknown>;
const value = (item: MediaItem, key: string): string =>
  typeof item[key] === 'string' ? (item[key] as string) : '';
const activeItems = (data: MediaItem[] | null): MediaItem[] =>
  (data || [])
    .filter((item) => item.isActive !== false)
    .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
function Card({ item }: { item: MediaItem }): React.JSX.Element {
  const title = value(item, 'title');
  const url = value(item, 'mediaUrl');
  return (
    <article className="flex flex-col gap-3 group h-full border border-black rounded-2xl overflow-hidden">
      <div className="relative rounded-t-xl overflow-hidden aspect-video bg-black/10">
        <img
          src={value(item, 'thumbnail')}
          alt={title}
          loading="lazy"
          className="w-full h-full object-cover"
        />
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Watch: ${title}`}
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/90 flex items-center justify-center shadow-lg"
        >
          <Play size={18} className="text-primary ml-0.5" fill="currentColor" />
        </a>
      </div>
      <div className="flex flex-col gap-1.5 p-3 flex-1">
        <h3 className="font-heading text-primary text-base sm:text-lg leading-snug line-clamp-2">{title}</h3>
        <p className="text-black/55 text-sm font-body leading-relaxed line-clamp-3">
          {value(item, 'description')}
        </p>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-auto text-primary text-xs tracking-widest uppercase"
        >
          Watch Now
        </a>
      </div>
    </article>
  );
}
export default function MediaSection(): React.JSX.Element {
  const fetchMedia = useSettingStore((state) => state.fetchMedia);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let mounted = true;
    void fetchMedia({ section: 'podcast' }).then((data) => {
      if (mounted) {
        setItems(activeItems(data));
        setLoading(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, [fetchMedia]);
  return (
    <section aria-label="Podcast media section" className="relative w-full overflow-hidden">
      <div className="relative z-10 max-w-7xl mx-auto px-4 pt-12 pb-16">
        <div className="text-center mb-8">
          <p className="text-primary text-sm tracking-widest uppercase">
            Podcasts &amp; <span className="text-gold">Insights</span>
          </p>
          <p className="text-black text-lg font-body">Listen to wisdom from Astro Sushil</p>
        </div>
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[0, 1, 2].map((n) => (
              <div key={n} className="aspect-video animate-pulse rounded-2xl bg-black/10" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="text-black/40 text-sm text-center py-10">No videos found.</p>
        ) : (
          <Swiper
            modules={[Autoplay, Navigation, A11y]}
            navigation
            loop
            autoplay={{ delay: 3500, disableOnInteraction: false }}
            spaceBetween={24}
            breakpoints={{
              540: { slidesPerView: 1.4 },
              768: { slidesPerView: 2 },
              1024: { slidesPerView: 2.5 },
              1280: { slidesPerView: 3 },
            }}
          >
            {items.map((item, index) => (
              <SwiperSlide key={value(item, '_id') || value(item, 'id') || index} className="h-auto">
                <Card item={item} />
              </SwiperSlide>
            ))}
          </Swiper>
        )}
      </div>
    </section>
  );
}
