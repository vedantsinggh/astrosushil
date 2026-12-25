'use client';
import { motion, type Variants } from 'framer-motion';
import { useRouter } from 'next/navigation';
const fade: Variants = {
  hidden: { opacity: 0, y: 30 },
  visible: (index = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.6, ease: 'easeOut', delay: index * 0.15 },
  }),
};
export default function OnlineAstrology(): React.JSX.Element {
  const router = useRouter();
  return (
    <section className="relative w-full overflow-hidden py-5">
      <div className="mx-auto max-w-7xl px-5">
        <motion.div
          className="mb-10 text-center lg:mb-14"
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.3 }}
        >
          <motion.h2
            variants={fade}
            custom={1}
            className="text-[28px] font-bold leading-tight text-primary sm:text-[36px] lg:text-[42px]"
          >
            Online Astrology Consultation with <span className="text-gold">Astro Sushil</span>
          </motion.h2>
          <motion.p variants={fade} custom={2} className="mx-auto mt-4 max-w-5xl text-xl text-primary">
            Personalized answers within the comfort of your own home. Expert Kundli analysis directly to your
            phone or computer in an online session. These sessions are customized to address your specific
            issues of career stall-outs, marriage delays, business stress and personal doubts. Astro Sushil
            delves into your birth chart, identifies the root causes of your difficult times, points out event
            timings and provides you with practical remedies that work for you.
          </motion.p>
          <motion.button
            variants={fade}
            custom={3}
            whileTap={{ scale: 0.97 }}
            type="button"
            onClick={() => router.push('/online-consultations/')}
            className="mt-5 rounded-lg bg-primary px-7 py-2.5 text-sm font-medium text-white transition-colors hover:bg-gold sm:text-base"
          >
            Book Online Consultation
          </motion.button>
        </motion.div>
      </div>
    </section>
  );
}
