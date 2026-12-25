'use client';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useSettingStore } from '../../store/usSettingStore';
type Item = Record<string, unknown>;
const text = (item: Item, key: string): string =>
  typeof item[key] === 'string' ? (item[key] as string) : '';
export default function GuidingCarousel({
  bgImage = '/Image/ProductBgNew.webp',
}: {
  bgImage?: string;
}): React.JSX.Element {
  const fetchMedia = useSettingStore((state) => state.fetchMedia);
  const [items, setItems] = useState<Item[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let mounted = true;
    void fetchMedia({ section: 'wishes' }).then((data) => {
      if (mounted) {
        setItems(
          (data || [])
            .filter((item) => item.isActive !== false)
            .sort((a, b) => Number(a.order || 0) - Number(b.order || 0)),
        );
        setLoading(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, [fetchMedia]);
  const max = Math.max(0, items.length - 1);
  return (
    <section className="relative w-full overflow-hidden" aria-label="Guiding You section">
      <img src={bgImage} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover" />
      <img src="/Image/paper.png" alt="" aria-hidden="true" className="absolute top-0 w-full z-10" />
      <img
        src="/Image/paper.png"
        alt=""
        aria-hidden="true"
        className="absolute bottom-0 w-full z-10 rotate-180"
      />
      <div className="relative z-10 max-w-7xl mx-auto px-5 py-16">
        <motion.h2
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-white md:text-5xl font-bold leading-tight text-center mb-12"
        >
          Astro Sushil – <span className="text-gold">Guiding You</span> Across the World
        </motion.h2>
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[0, 1, 2].map((n) => (
              <div key={n} className="aspect-video animate-pulse rounded-2xl bg-white/20" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="text-white/50 text-sm text-center py-10">No wishes found.</p>
        ) : (
          <div className="relative">
            <button
              type="button"
              onClick={() => setIndex((value) => Math.max(0, value - 1))}
              disabled={index === 0}
              aria-label="Previous"
              className="absolute z-20 top-1/2 -left-4 w-9 h-9 rounded-full bg-black/40 text-white disabled:opacity-30"
            >
              <ChevronLeft size={18} />
            </button>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {items.slice(index, index + 3).map((item, offset) => (
                <article
                  key={text(item, '_id') || index + offset}
                  className="bg-white/5 backdrop-blur rounded-2xl overflow-hidden border border-white/10"
                >
                  <div className="aspect-video overflow-hidden">
                    {text(item, 'thumbnail') || text(item, 'mediaUrl') ? (
                      <img
                        src={text(item, 'thumbnail') || text(item, 'mediaUrl')}
                        alt={text(item, 'personName') || text(item, 'title')}
                        className="w-full h-full object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="p-5">
                    <span className="text-[10px] tracking-widest uppercase text-gold">
                      {text(item, 'personName')}
                    </span>
                    <h3 className="text-white font-bold text-lg">{text(item, 'title')}</h3>
                    <p className="text-white/70 text-sm line-clamp-3">{text(item, 'description')}</p>
                  </div>
                </article>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setIndex((value) => Math.min(max, value + 1))}
              disabled={index >= max}
              aria-label="Next"
              className="absolute z-20 top-1/2 -right-4 w-9 h-9 rounded-full bg-black/40 text-white disabled:opacity-30"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
