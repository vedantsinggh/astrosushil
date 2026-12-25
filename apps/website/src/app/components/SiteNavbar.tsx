'use client';

import Link from 'next/link';
import { Menu, ShoppingCart, User, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import CurrencySelector from './CurrencySelector';
import { useAuthStore } from '../../store/useAuthStore';
import { useCartStore } from '../../store/useCartStore';
import { useGuestCartStore } from '../../store/useGuestCartStore';
import { useCurrencyStore } from '../../store/useCurrencyStore';
import { useSettingStore } from '../../store/usSettingStore';

const NAV_LINKS = [
  ['Home', '/'],
  ['About Us', '/about-us/'],
  ['Kundli', '/free-online-kundli'],
  ['Courses', '/courses/'],
  ['Webinars', '/webinars'],
  ['Consultations', '/online-consultations/'],
  ['Products', '/products/'],
  ['Reports', '/personalized-astrology-reports'],
  ['Contact Us', '/contact-us/'],
  ['Blogs', '/blog/'],
] as const;

const samePath = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');

export default function SiteNavbar() {
  const pathname = usePathname() || '/';
  const [menuOpen, setMenuOpen] = useState(false);
  const user = useAuthStore((state) => state.user) as { fullName?: string } | null;
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const bootstrapSession = useAuthStore((state) => state.bootstrapSession);
  const cart = useCartStore((state) => state.cart) as
    { items?: Array<{ quantity?: number }> } | Array<{ quantity?: number }>;
  const guestItems = useGuestCartStore((state) => state.items) as Array<{ quantity?: number }>;
  const currency = useCurrencyStore((state) => state.currency);
  const fetchRates = useCurrencyStore((state) => state.fetchRates);
  const fetchSettings = useSettingStore((state) => state.fetchSettings);
  const countItems = (items: Array<{ quantity?: number }> | undefined) =>
    (items || []).reduce((sum, item) => sum + (item.quantity || 0), 0);
  const cartCount = isAuthenticated
    ? countItems(Array.isArray(cart) ? cart : cart?.items)
    : countItems(guestItems);

  useEffect(() => {
    void bootstrapSession();
    void fetchRates();
    void fetchSettings();
  }, [bootstrapSession, fetchRates, fetchSettings]);

  const closeMenu = () => setMenuOpen(false);
  const firstName = user?.fullName?.trim().split(/\s+/)[0] || 'Account';

  return (
    <header
      role="banner"
      className="sticky top-0 z-50 w-full border-b border-white/10 bg-[#121045] text-white"
    >
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-2.5 xl:px-6">
        <Link href="/" aria-label="Astro Sushil - Home" className="shrink-0">
          <img
            src="/logo/logo.webp"
            alt="Astro Sushil logo"
            width={56}
            height={56}
            className="h-12 w-12 object-contain xl:h-14 xl:w-14"
          />
        </Link>
        <nav aria-label="Main navigation" className="hidden items-center gap-3 lg:flex xl:gap-5">
          {NAV_LINKS.map(([label, href]) => (
            <Link
              key={href}
              href={href}
              aria-current={samePath(pathname, href) ? 'page' : undefined}
              className="whitespace-nowrap text-sm transition-colors hover:text-gold"
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <CurrencySelector />
          <Link
            href="/cart"
            aria-label={`Cart${cartCount ? `, ${cartCount} items` : ''}`}
            className="relative rounded-md p-2 hover:bg-white/10"
          >
            <ShoppingCart size={20} />
            {cartCount > 0 ? (
              <span className="absolute -right-1 -top-1 rounded-full bg-gold px-1.5 text-xs">
                {cartCount}
              </span>
            ) : null}
          </Link>
          <Link
            href="/dashboard/"
            className="hidden rounded-md bg-gold px-4 py-2 text-sm font-medium hover:opacity-90 sm:block"
          >
            {isAuthenticated ? firstName : 'Login'}
          </Link>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            className="rounded-md border border-white/20 p-2 lg:hidden"
          >
            <>{menuOpen ? <X size={22} /> : <Menu size={22} />}</>
          </button>
        </div>
      </div>
      {menuOpen ? (
        <div className="border-t border-white/10 bg-[#121045] px-5 py-3 lg:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col">
            {NAV_LINKS.map(([label, href]) => (
              <Link
                key={href}
                href={href}
                onClick={closeMenu}
                aria-current={samePath(pathname, href) ? 'page' : undefined}
                className="border-b border-white/10 py-3 text-white/90 hover:text-gold"
              >
                {label}
              </Link>
            ))}
            <Link href="/dashboard/" onClick={closeMenu} className="flex items-center gap-2 py-3 text-gold">
              <User size={17} />
              {isAuthenticated ? firstName : 'Login'}
            </Link>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
