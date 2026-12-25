/* eslint-disable no-unused-vars */
import { motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import PageHero from '../../components/HeroPage';
import { GenerateKundliForm } from './KundliGenerate';

const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  show: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.55, delay: i * 0.1, ease: [0.22, 1, 0.36, 1] },
  }),
};

export default function KundliPage(): React.JSX.Element {
  return (
    <>
      <PageHero
        title="Free Online Kundli | Accurate Janam Kundli Analysis by Astro Sushil Kumar Singh"
        highlight="Free Online Kundli"
        subtitle="Whether you're navigating career, marriage, or personal growth, your birth chart holds the blueprint to your journey Astro Sushil makes Vedic wisdom effortless with our accurate Free Online Kundli tool, giving you a fast, reliable janam kundli online reading right from home in just a few clicks."
        ctaBtn="Talk to Astrologer Sushil Kumar Singh"
        breadcrumbs={[
          { label: 'Home', href: '/' },
          {
            label: 'Kundli',
            href: '/free-online-kundli',
          },
        ]}
      />
      <section className=" bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 space-y-6  mb-12">
          <GenerateKundliForm />
        </div>
      </section>
    </>
  );
}
