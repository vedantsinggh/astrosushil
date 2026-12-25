import { motion } from 'framer-motion';
import PageHero from './HeroPage';
import { ChevronRight } from 'lucide-react';
import { useRouter } from 'next/navigation';

type ThankYouType = 'consultation' | 'product' | 'report' | 'contact';
const messages: Record<ThankYouType, string> = {
  consultation:
    'Thank you for booking your astrology consultation with us. Your appointment has been successfully confirmed, and the universe is already aligning powerful insights for your path ahead.',
  product:
    'Thank you for booking your product with us. Your order has been successfully confirmed, and the universe is already aligning powerful insights for your path ahead.',
  report:
    'Thank you for choosing our Kundli Report service. Your personalized Kundli report is currently being prepared based on your birth details. You will receive your complete Kundli report within the next 2 days.',
  contact:
    "Thank you for reaching out to Astro Sushil. We've received your message and our team will get back to you within 24–48 hours.",
};

export default function ThankYouPage({ type }: { type: ThankYouType }) {
  const router = useRouter();
  return (
    <>
      <PageHero
        title="Thankyou"
        subtitle="The extraordinary world of astrology, an ancient science that illuminates personality, purpose, and possibility. Every moment holds cosmic meaning"
      />
      <div className="max-w-7xl mx-auto px-5">
        <motion.div
          className="text-center my-10 lg:mb-14 flex flex-col items-center"
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.3 }}
        >
          <motion.p className="text-sm font-semibold uppercase tracking-[0.22em] text-primary block mb-3">
            Thankyou
          </motion.p>
          <motion.h2 className="text-primary text-[28px] sm:text-[36px] lg:text-[42px] font-bold leading-tight">
            Your Cosmic <span className="text-gold">Journey Begins</span>
          </motion.h2>
          <motion.p className="mt-4 text-primary text-xl max-w-5xl mx-auto">{messages[type]}</motion.p>
          <motion.button
            onClick={() => router.push('/')}
            className="mt-8 flex items-center gap-2 text-sm md:text-lg bg-primary text-white px-6 py-3 rounded-xl cursor-pointer hover:bg-gold transition-all duration-700"
          >
            Back to Home <ChevronRight className="w-4 h-4" />
          </motion.button>
        </motion.div>
      </div>
    </>
  );
}
