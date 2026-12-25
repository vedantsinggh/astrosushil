'use client';
import { motion } from 'framer-motion';
import { SHARED_REPORT_ASSETS } from '../../data/reportCatalogMeta';
type Feature = { icon?: string; title: string; description: string };
type RecordValue = Record<string, unknown>;
type Props = { report?: RecordValue; meta?: RecordValue };
const DEFAULT_FEATURES: Feature[] = [
  {
    icon: '/Image/Service/In-Person.png',
    title: 'Love Compatibility & Relationship Insights',
    description:
      'Explore your emotional tendencies, attachment style, and how you connect in relationships. Discover compatibility patterns, potential challenges, and what influences your love life.',
  },
  {
    icon: '/Image/Service/Wristwatch.png',
    title: 'Career Growth & Success Path',
    description:
      'Gain clear direction on whether a job, business, or independent path aligns best with your strengths. Understand your potential for success in government roles and competitive exams.',
  },
  {
    icon: '/Image/Service/LogoBrand.png',
    title: 'Wealth & Prosperity Guidance',
    description:
      'Gain a clear understanding of your income patterns, savings potential, and financial growth opportunities. Identify hidden obstacles affecting your wealth and learn the right timing for investments and decisions.',
  },
  {
    icon: '/Image/Service/OnlineVastu.png',
    title: 'Prosperity & Life Comforts',
    description:
      'Discover the periods when financial growth and asset accumulation are most favorable. Gain insights into opportunities for acquiring property, vehicles, and enhancing your lifestyle.',
  },
  {
    icon: '/Image/Service/Age.png',
    title: 'Holistic Health & Wellness Guidance',
    description:
      'Discover your natural health tendencies and emotional balance through planetary influences. Gain insights into potential health patterns and areas that need attention.',
  },
];
const str = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const list = (value: unknown): Feature[] =>
  Array.isArray(value)
    ? value
        .filter((item): item is RecordValue => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          icon: str(item.icon),
          title: str(item.title, 'Insight'),
          description: str(item.description),
        }))
    : [];
function ServiceCard({
  feature,
  accent,
  illustrationUrl,
}: {
  feature: Feature;
  accent?: string;
  illustrationUrl?: string;
}): React.JSX.Element {
  return (
    <div className="relative h-full pb-6 pt-8">
      <div
        className="absolute left-5 top-2 z-10 flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-md"
        style={{ border: `1.5px solid ${accent || '#e6dcf8'}` }}
      >
        <img
          src={feature.icon || illustrationUrl || SHARED_REPORT_ASSETS.insightStar}
          alt={feature.title}
          className="h-9 w-9 object-contain"
        />
      </div>
      <motion.div
        variants={{ hidden: { opacity: 0, y: 24 }, visible: { opacity: 1, y: 0 } }}
        className="flex h-full flex-col rounded-2xl border border-secondary bg-secondary/75 px-5 pb-8 pt-12 shadow-sm"
      >
        <h3 className="mb-2.5 mt-2 text-start text-lg font-bold leading-snug text-primary">
          {feature.title}
        </h3>
        <p className="text-start text-sm leading-relaxed text-[#444460]">{feature.description}</p>
      </motion.div>
    </div>
  );
}
export default function ReportInclude({ report = {}, meta = {} }: Props): React.JSX.Element {
  const custom = list(report.features).length
    ? list(report.features)
    : list(report.benefits).length
      ? list(report.benefits)
      : list(meta.highlights);
  const items = custom.length ? custom : DEFAULT_FEATURES;
  const name = str(report.name || meta.badgeLabel, 'Kundali Report');
  const illustration = str(report.illustrationUrl || meta.illustrationUrl);
  return (
    <section className="bg-white px-4 py-12 sm:px-8 lg:px-12">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        className="mb-10 text-center"
      >
        <p className="mb-2 text-sm font-bold uppercase tracking-[0.18em] text-primary">{name}</p>
        <h2 className="mx-auto mb-3 text-[clamp(26px,4vw,40px)] font-bold leading-tight text-primary">
          What&apos;s Included in Your <br />
          <span className="text-gold">{name}</span>
        </h2>
        <img
          src={SHARED_REPORT_ASSETS.sectionDivider}
          alt=""
          aria-hidden="true"
          className="mx-auto mt-2 w-64 opacity-80 sm:w-80"
        />
      </motion.div>
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((feature, index) => (
          <ServiceCard
            key={`${feature.title}-${index}`}
            feature={feature}
            accent={str(meta.accent)}
            illustrationUrl={illustration}
          />
        ))}
      </div>
    </section>
  );
}
