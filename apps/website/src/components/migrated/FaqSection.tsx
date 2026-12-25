'use client';
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  ChevronDown,
  CreditCard,
  HelpCircle,
  Phone,
  Settings,
  ShoppingBag,
  User,
} from 'lucide-react';
import { useSettingStore } from '../../store/usSettingStore';
type Faq = { question?: string; answer?: string; page?: string; isActive?: boolean; order?: number };
type Category = {
  id: string;
  label: string;
  icon: typeof User;
  pageKeys: readonly string[];
  faqs: Array<{ q: string; a: string }>;
};
const configs: Category[] = [
  { id: 'about', label: 'About Astro Sushil', icon: User, pageKeys: ['about'], faqs: [] },
  { id: 'consultations', label: 'Consultations', icon: Phone, pageKeys: ['consultations'], faqs: [] },
  { id: 'courses', label: 'Courses & Learning', icon: BookOpen, pageKeys: ['courses'], faqs: [] },
  { id: 'products', label: 'Digital Products', icon: ShoppingBag, pageKeys: ['digitalproducts'], faqs: [] },
  { id: 'payments', label: 'Payments & Refunds', icon: CreditCard, pageKeys: ['payments'], faqs: [] },
  { id: 'support', label: 'Support & Contact', icon: HelpCircle, pageKeys: ['supportcontact'], faqs: [] },
  { id: 'advanced', label: 'Advanced', icon: Settings, pageKeys: ['advanced'], faqs: [] },
];
function Accordion({
  faq,
  open,
  onToggle,
}: {
  faq: { q: string; a: string };
  open: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-gray-200">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-4 bg-gray-50 px-6 py-4 text-left"
      >
        <span className="font-heading text-lg font-medium text-primary">{faq.q}</span>
        <ChevronDown size={18} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
          >
            <p className="px-6 pb-5 pt-2 text-base text-gray-600">{faq.a}</p>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
export default function FaqSection({ faqs: reportFaqs }: { faqs?: Faq[] }): React.JSX.Element {
  const { faqs, loading, fetchFAQs } = useSettingStore();
  const [active, setActive] = useState('about');
  const [open, setOpen] = useState(0);
  useEffect(() => {
    if (!reportFaqs) void fetchFAQs();
  }, [fetchFAQs, reportFaqs]);
  const categories = useMemo<Category[]>(
    () =>
      configs
        .map((config) => ({
          ...config,
          faqs: (reportFaqs || (faqs as Faq[]))
            .filter(
              (faq) =>
                faq.isActive !== false &&
                (reportFaqs ||
                  config.pageKeys.some(
                    (key) => key === (faq.page || '').trim().toLowerCase().replace(/\s+/g, ''),
                  )),
            )
            .sort((a, b) => (a.order || 0) - (b.order || 0))
            .map((faq) => ({ q: faq.question || '', a: faq.answer || '' })),
        }))
        .filter((category) => category.faqs.length),
    [faqs, reportFaqs],
  );
  const current = categories.find((category) => category.id === active) || categories[0];
  const items: Category[] = reportFaqs
    ? [
        {
          ...configs[0],
          id: 'report',
          label: 'Report FAQs',
          faqs: reportFaqs.map((faq) => ({ q: faq.question || '', a: faq.answer || '' })),
        },
      ]
    : categories;
  const selected = reportFaqs ? items[0] : current;
  return (
    <section aria-labelledby="faq-heading" className="bg-white py-10">
      <div className="mx-auto max-w-7xl px-5">
        <motion.div
          initial={{ opacity: 0, y: 22 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="mb-12 text-center"
        >
          <h2 id="faq-heading" className="text-3xl font-bold text-primary sm:text-4xl">
            Frequently Asked <span className="text-gold">Questions</span>
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-black sm:text-lg">
            Find answers to common questions about consultations, courses, and services
          </p>
        </motion.div>
        {!reportFaqs && (
          <nav className="mb-8 flex flex-wrap gap-2" aria-label="FAQ categories">
            {items.map((category) => {
              const Icon = category.icon;
              return (
                <button
                  type="button"
                  key={category.id}
                  onClick={() => {
                    setActive(category.id);
                    setOpen(0);
                  }}
                  className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm ${selected?.id === category.id ? 'bg-primary text-white' : 'bg-gray-50 text-gray-500'}`}
                >
                  <Icon size={15} />
                  {category.label}
                </button>
              );
            })}
          </nav>
        )}
        {loading && !items.length ? (
          <p className="py-8 text-center text-sm text-gray-400">Loading FAQs…</p>
        ) : (
          <motion.dl
            key={selected?.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="mx-auto flex max-w-3xl flex-col"
          >
            {selected?.faqs.map((faq, index) => (
              <Accordion
                key={`${selected.id}-${index}`}
                faq={faq}
                open={open === index}
                onToggle={() => setOpen(open === index ? -1 : index)}
              />
            ))}
          </motion.dl>
        )}
      </div>
    </section>
  );
}
