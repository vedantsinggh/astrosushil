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
export default function AboutAstrologer(): React.JSX.Element {
  const router = useRouter();
  return (
    <section className="relative w-full overflow-hidden py-12">
      <img
        src="/Image/bg.webp"
        alt=""
        aria-hidden="true"
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="mx-auto max-w-7xl px-5">
        <motion.div
          className="mb-10 text-center lg:mb-14"
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.3 }}
        >
          <motion.p
            variants={fade}
            custom={0}
            className="mb-3 text-sm font-semibold uppercase tracking-[0.22em] text-primary"
          >
            About Astrologer
          </motion.p>
          <motion.h2
            variants={fade}
            custom={1}
            className="text-[28px] font-bold leading-tight text-primary sm:text-[36px] lg:text-[42px]"
          >
            Astro Sushil Kumar Singh – <span className="text-gold">Vedic Astrologer in India</span>
          </motion.h2>
          <motion.p variants={fade} custom={2} className="mx-auto mt-4 max-w-5xl text-xl text-primary">
            Astro Sushil Sir is known for his profound wisdom, clear guidance, and deeply intuitive
            understanding of Vedic astrology. With a calm presence and an extraordinary ability to simplify
            even the most complex cosmic patterns, he helps people find clarity, direction, and confidence in
            their life journey. His insights are trusted, his predictions are precise, and his approach is
            always rooted in sincerity and compassion.
          </motion.p>
        </motion.div>
        <motion.div
          className="relative grid grid-cols-1 items-center gap-8 overflow-hidden lg:grid-cols-[1fr_auto] lg:gap-12"
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.2 }}
        >
          <div className="relative z-10 space-y-3">
            <motion.h3
              variants={fade}
              custom={0}
              className="text-[22px] font-bold leading-snug text-primary sm:text-3xl"
            >
              Our Story
            </motion.h3>
            <motion.p variants={fade} custom={1} className="max-w-4xl text-xl leading-relaxed text-primary">
              Astro Sushil Kumar Singh is one of India&apos;s most trusted astrology authorities, carrying
              forward the legacy of his revered mentor K.N. Rao. Since beginning his astrological journey as a
              child, he has grown into a global-facing guide—blending the time-tested wisdom of Vedic and Nadi
              traditions with the precision of modern.
              <br />
              <br />
              His lineage traces back to the Suryavanshi (Sun-Dynasty) roots of Ayodhya, invoking the enduring
              spirit of the Ramayana and its dharmic values. Under his guidance, ancient scriptures meet the
              demands of today&apos;s world—empowering professionals, families, and seekers with clear,
              actionable direction.
            </motion.p>
            <motion.button
              variants={fade}
              custom={3}
              whileTap={{ scale: 0.97 }}
              type="button"
              onClick={() => router.push('/about-us/')}
              className="mt-2 rounded-lg bg-primary px-7 py-2.5 text-sm font-medium text-white transition-colors hover:bg-gold sm:text-base"
            >
              Read More
            </motion.button>
          </div>
          <motion.div
            variants={fade}
            custom={1}
            className="relative z-10 flex shrink-0 justify-center lg:justify-end"
          >
            <img
              src="/Image/About.webp"
              alt="Astro Sushil Kumar Singh"
              loading="lazy"
              width={400}
              height={480}
            />
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}
