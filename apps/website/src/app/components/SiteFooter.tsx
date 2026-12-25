import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

const QUICK_LINKS = [
  ['Home', '/'],
  ['About Sushil Ji', '/about-us/'],
  ['Courses', '/courses/'],
  ['Book Consultation', '/online-consultations/'],
  ['Our Products', '/products/'],
  ['Contact Us', '/contact-us/'],
] as const;
const RESOURCES = [
  ['Terms & Conditions', '/terms-conditions/'],
  ['Privacy Policy', '/privacy-policy/'],
  ['Cancellation & Refund', '/cancellation-refund-policy/'],
  ['Shipping & Delivery', '/shipping-delivery-policy/'],
  ['Our Blogs', '/blog/'],
] as const;

export default function SiteFooter() {
  return (
    <footer className="relative w-full overflow-hidden text-white" aria-label="Site footer">
      <div className="absolute inset-0 bg-[#121045]" aria-hidden="true" />
      <div className="relative z-10 mx-auto max-w-7xl">
        <div className="flex w-full items-end justify-end px-6 py-5">
          <Link
            href="/contact-us/"
            className="group flex items-center gap-4 rounded-full bg-[#8f6d16] px-6 py-1 text-lg"
          >
            <span>Contact Us</span>
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-black">
              <ArrowRight size={20} />
            </span>
          </Link>
        </div>
        <div className="border-t border-white/15 px-6 py-10">
          <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-4">
            <Link href="/" aria-label="Astro Sushil Home">
              <img
                src="/logo/logo.webp"
                alt="Astro Sushil logo"
                width={128}
                height={128}
                className="h-32 w-auto object-contain"
              />
            </Link>
            <FooterNav title="Quick Links" links={QUICK_LINKS} />
            <FooterNav title="Resources" links={RESOURCES} />
            <div>
              <h2 className="mb-5 text-[22px] font-bold text-gold">Contact</h2>
              <p className="text-white/75">WhatsApp/Call</p>
              <a href="tel:+919217409443" className="block text-white/75 hover:text-white">
                +91-92174-09443
              </a>
              <a href="tel:+916393551359" className="block text-white/75 hover:text-white">
                +91-63935-51359
              </a>
            </div>
          </div>
          <div className="mt-8 border-t border-white/10 py-4 text-center text-sm">
            ©Copyright Astro-Sushil 2026
          </div>
        </div>
      </div>
    </footer>
  );
}

function FooterNav({ title, links }: { title: string; links: readonly (readonly [string, string])[] }) {
  return (
    <nav aria-label={title}>
      <h2 className="mb-5 text-[22px] font-bold text-gold">{title}</h2>
      <ul className="flex flex-col gap-2">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className="block text-[15px] text-white">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
