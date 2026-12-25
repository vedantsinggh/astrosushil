'use client';
import { motion, type Variants } from 'framer-motion';
import { useRouter } from 'next/navigation';
const fade: Variants = {
  hidden: { opacity: 0, y: 28 },
  visible: (delay = 0) => ({ opacity: 1, y: 0, transition: { duration: 0.6, ease: 'easeOut', delay } }),
};
export default function KundliSection(): React.JSX.Element {
  const router = useRouter();
  return (
    <section aria-labelledby="kundli-heading" className="relative w-full bg-white py-8 sm:py-10 lg:py-12">
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-5 px-5 lg:grid-cols-2">
        <div className="flex flex-col items-start gap-5">
          <motion.p
            variants={fade}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true }}
            custom={0}
            className="w-full text-center text-sm font-semibold uppercase tracking-widest text-primary sm:text-base"
          >
            Kundli &amp; Report
          </motion.p>
          <motion.h2
            id="kundli-heading"
            variants={fade}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true }}
            custom={0.1}
            className="w-full text-center font-heading text-3xl text-primary sm:text-4xl lg:text-[2.6rem] xl:text-5xl"
          >
            Trusted <span className="text-gold">Kundli</span> Experts
          </motion.h2>
          <motion.p
            variants={fade}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true }}
            custom={0.2}
            className="mx-auto max-w-4xl text-center text-sm text-black/65 sm:text-xl"
          >
            Where Numbers Reveal Your Destiny uncovers the hidden meaning behind your birth numbers and name
            vibrations. Our expert numerologists provide personalized insights into your personality, life
            path, and future opportunities. Use the power of numbers to make confident decisions and align
            with your true potential.
          </motion.p>
          <motion.div
            variants={fade}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true }}
            custom={0.3}
            className="flex w-full justify-center pt-5"
          >
            <button
              type="button"
              onClick={() => router.push('/free-online-kundli/')}
              className="rounded-lg bg-primary px-6 py-3 text-base font-medium text-white transition-colors hover:bg-gold"
            >
              Generate Kundli Report
            </button>
          </motion.div>
        </div>
        <motion.div
          initial={{ opacity: 0, scale: 0.88, rotate: -6 }}
          whileInView={{ opacity: 1, scale: 1, rotate: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.9, ease: 'easeOut', delay: 0.15 }}
          className="flex justify-center lg:justify-end"
        >
          <div className="relative h-72 w-72 sm:h-80 sm:w-80 lg:h-96 lg:w-96">
            <div className="absolute inset-0 scale-90 rounded-full bg-gold/10 blur-2xl" />
            <img
              src="/Image/mandala-poster.webp"
              alt="Mandala"
              loading="lazy"
              width={400}
              height={400}
              className="h-full w-full animate-spin object-contain [animation-duration:8s]"
            />
          </div>
        </motion.div>
      </div>
    </section>
  );
}
