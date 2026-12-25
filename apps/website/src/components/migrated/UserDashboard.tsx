'use client';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarCheck, Download, FileText, Heart, LogOut, Menu, ShoppingBag, User, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams, type ReadonlyURLSearchParams } from 'next/navigation';
import PageHero from '../HeroPage';
import LogoutConfirm from '../../utils/LogoutConfirm';
import { useAuthStore } from '../../store/useAuthStore';
import MyConsultationsPage from './MyConsultationsPage';
import MyOrdersPage from './MyOrders';
import MyProfile from './MyProfile';
import { DownloadsSection, MyReportsSection } from './AccountResources';
import WishlistPage from './WishlistPage';
type Path = '/dashboard' | '/orders' | '/consultations' | '/reports' | '/wishlist' | '/downloads';
type NavItem = { label: string; icon: typeof User; path: Path };
const NAV_ITEMS: NavItem[] = [
  { label: 'My Profile', icon: User, path: '/dashboard' },
  { label: 'My Orders', icon: ShoppingBag, path: '/orders' },
  { label: 'My Consultations', icon: CalendarCheck, path: '/consultations' },
  { label: 'My Reports', icon: FileText, path: '/reports' },
  { label: 'Wishlist', icon: Heart, path: '/wishlist' },
  { label: 'Downloads', icon: Download, path: '/downloads' },
];
const TAB_QUERY_MAP: Record<string, Path> = {
  profile: '/dashboard',
  dashboard: '/dashboard',
  orders: '/orders',
  reports: '/reports',
  wishlist: '/wishlist',
  consultations: '/consultations',
  downloads: '/downloads',
};
const PATH_TO_TAB: Record<Path, string> = {
  '/dashboard': 'profile',
  '/orders': 'orders',
  '/reports': 'reports',
  '/wishlist': 'wishlist',
  '/consultations': 'consultations',
  '/downloads': 'downloads',
};
function SideLink({
  item,
  active,
  onClick,
}: {
  item: NavItem;
  active: boolean;
  onClick: (path: Path) => void;
}): React.JSX.Element {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={() => onClick(item.path)}
      className={`w-full flex items-center gap-3 px-5 py-3.5 text-sm font-medium text-left cursor-pointer ${active ? 'bg-primary rounded-l-lg text-white' : 'text-primary bg-secondary rounded-l-lg rounded-tr-3xl border-dashed border'}`}
    >
      <Icon size={16} className="shrink-0" />
      {item.label}
    </button>
  );
}
export default function UserDashboard(): React.JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams() as ReadonlyURLSearchParams;
  const { logout, user, isAuthenticated, getProfile } = useAuthStore();
  const [isLogoutOpen, setIsLogoutOpen] = useState(false);
  const [activePath, setActivePath] = useState<Path>(
    () => TAB_QUERY_MAP[searchParams.get('tab')?.toLowerCase() || ''] || '/dashboard',
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => {
    const path = TAB_QUERY_MAP[searchParams.get('tab')?.toLowerCase() || ''];
    if (path) setActivePath(path);
  }, [searchParams]);
  useEffect(() => {
    if (!searchParams.has('tab')) router.replace(`${pathname}?tab=${PATH_TO_TAB[activePath]}`);
  }, [activePath, pathname, router, searchParams]);
  useEffect(() => {
    if (isAuthenticated && !user) void getProfile();
  }, [isAuthenticated, user, getProfile]);
  const activeItem = NAV_ITEMS.find((item) => item.path === activePath) || NAV_ITEMS[0];
  const handleNav = (path: Path) => {
    setActivePath(path);
    router.push(`${pathname}?tab=${PATH_TO_TAB[path]}`);
    setDrawerOpen(false);
  };
  const handleLogout = () => {
    void logout();
    router.push('/');
  };
  const panel =
    activePath === '/dashboard' ? (
      <MyProfile />
    ) : activePath === '/orders' ? (
      <MyOrdersPage />
    ) : activePath === '/reports' ? (
      <MyReportsSection />
    ) : activePath === '/wishlist' ? (
      <WishlistPage />
    ) : activePath === '/consultations' ? (
      <MyConsultationsPage />
    ) : (
      <DownloadsSection />
    );
  const ActiveIcon = activeItem.icon;
  return (
    <>
      <PageHero
        title="Dashboard"
        highlight="Dashboard"
        subtitle="Your personal dashboard"
        breadcrumbs={[
          { label: 'Home', href: '/' },
          { label: 'Dashboard', href: '/dashboard' },
        ]}
      />
      <div className="bg-white flex flex-col">
        <div className="lg:hidden flex items-center justify-between px-4 py-3 bg-primary text-white">
          <span className="font-heading text-base">{activeItem.label}</span>
          <button type="button" onClick={() => setDrawerOpen((value) => !value)} aria-label="Toggle menu">
            {drawerOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        <div className="h-full flex flex-1 max-w-7xl mx-auto w-full px-0 sm:px-4 lg:px-6 xl:px-8 py-0 lg:py-8 gap-0 lg:gap-6">
          <aside className="hidden lg:flex flex-col w-56 xl:min-w-72 shrink-0 rounded-2xl overflow-hidden shadow-lg self-start sticky top-24 px-4 bg-white">
            <nav className="flex flex-col py-2 gap-2">
              {NAV_ITEMS.map((item) => (
                <SideLink key={item.path} item={item} active={activePath === item.path} onClick={handleNav} />
              ))}
            </nav>
            <button
              type="button"
              onClick={() => setIsLogoutOpen(true)}
              className="mt-auto border-t py-3 text-red-500 flex items-center gap-3 px-5"
            >
              <LogOut size={16} />
              Logout
            </button>
          </aside>
          <AnimatePresence>
            {drawerOpen && (
              <motion.aside
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                className="fixed top-0 left-0 z-40 h-full w-64 bg-primary shadow-2xl lg:hidden"
              >
                <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
                  <p className="text-white font-heading">Menu</p>
                  <button type="button" onClick={() => setDrawerOpen(false)} className="text-white">
                    <X size={20} />
                  </button>
                </div>
                <nav className="flex flex-col py-2">
                  {NAV_ITEMS.map((item) => (
                    <SideLink
                      key={item.path}
                      item={item}
                      active={activePath === item.path}
                      onClick={handleNav}
                    />
                  ))}
                </nav>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-white p-5 flex items-center gap-2"
                >
                  <LogOut size={16} />
                  Logout
                </button>
              </motion.aside>
            )}
          </AnimatePresence>
          <main className="flex-1 bg-white min-w-0">
            <div className="rounded-none lg:rounded-2xl overflow-hidden">
              <div className="flex bg-primary items-center gap-3 px-6 py-4 text-white">
                <ActiveIcon size={17} />
                <h1 className="font-heading text-lg">{activeItem.label}</h1>
              </div>
              <div className="px-5 sm:px-8 py-7 sm:py-8 bg-secondary">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activePath}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    {panel}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </main>
        </div>
      </div>
      <LogoutConfirm isOpen={isLogoutOpen} onClose={() => setIsLogoutOpen(false)} onConfirm={handleLogout} />
    </>
  );
}
