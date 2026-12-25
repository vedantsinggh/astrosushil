'use client';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Play } from 'lucide-react';
import { useSettingStore } from '../../store/usSettingStore';
type Item = Record<string, unknown>;
const text = (item: Item, key: string): string =>
  typeof item[key] === 'string' ? (item[key] as string) : '';
export default function CelebritySection(): React.JSX.Element {
  const fetchMedia = useSettingStore((state) => state.fetchMedia);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let mounted = true;
    void fetchMedia({ section: 'celebrity' }).then((data) => {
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
  return (
    <section
      aria-labelledby="celebrity-heading"
      className="relative w-full py-4 sm:py-6 lg:py-8 overflow-hidden"
    >
      <img
        src="/Image/bg.webp"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover"
      />
      <div className="relative z-10 max-w-7xl mx-auto px-5">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="flex flex-col items-center text-center gap-4 mb-12"
        >
          <h2
            id="celebrity-heading"
            className="text-primary text-3xl sm:text-4xl md:text-5xl leading-tight font-bold"
          >
            Stars Who Rely on <span className="text-gold">Astro Sushil's</span> Guidance
          </h2>
          <p className="text-black text-xl font-body">
            Exclusive meetings with celebrities and spiritual leaders
          </p>
        </motion.div>
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[0, 1, 2].map((n) => (
              <div key={n} className="aspect-video animate-pulse rounded-2xl bg-black/10" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="text-black/40 text-sm text-center py-10">No celebrity videos found.</p>
        ) : (
          <div
            className={`grid gap-6 ${items.length === 2 ? 'grid-cols-1 sm:grid-cols-2 max-w-4xl mx-auto' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}
          >
            {items.map((item, index) => {
              const title = text(item, 'title');
              const url = text(item, 'mediaUrl');
              return (
                <motion.article
                  key={text(item, '_id') || index}
                  initial={{ opacity: 0, y: 28 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  className="flex flex-col gap-4 shadow-md rounded-xl"
                >
                  <div className="relative rounded-2xl overflow-hidden aspect-video bg-black/10">
                    <img
                      src={text(item, 'thumbnail') || url}
                      alt={title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Play: ${title}`}
                      className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/90 flex items-center justify-center shadow-lg"
                    >
                      <Play size={18} className="text-primary" fill="currentColor" />
                    </a>
                  </div>
                  <div className="p-4">
                    <h3 className="font-heading text-black text-lg leading-snug">{title}</h3>
                    <p className="text-black/55 text-sm leading-relaxed">{text(item, 'description')}</p>
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
