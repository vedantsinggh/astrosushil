'use client';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { AnimatePresence, motion, type Variants } from 'framer-motion';
import { BookOpen, LogOut, ShoppingBag, User } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '../../store/useAuthStore';
import LogoutConfirm from '../../utils/LogoutConfirm';
interface Props {
  isOpen: boolean;
  onClose: () => void;
  triggerRef?: RefObject<HTMLElement | null>;
  dropUp?: boolean;
}
const MENU_ITEMS = [
  { label: 'My Profile', path: '/dashboard', icon: User },
  { label: 'My Orders', path: '/orders', icon: ShoppingBag },
  { label: 'My Bookings', path: '/consultations', icon: BookOpen },
];
const dropdownVariants = (dropUp: boolean): Variants => ({
  hidden: { opacity: 0, y: dropUp ? 8 : -8, scale: 0.96 },
  visible: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.18, ease: 'easeOut' } },
  exit: { opacity: 0, y: dropUp ? 6 : -6, scale: 0.96, transition: { duration: 0.14, ease: 'easeIn' } },
});
export default function ProfileDropdown({
  isOpen,
  onClose,
  triggerRef,
  dropUp = false,
}: Props): React.JSX.Element {
  const { user, logout } = useAuthStore();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [isLogoutOpen, setIsLogoutOpen] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    const handler = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(target) &&
        triggerRef?.current &&
        !triggerRef.current.contains(target)
      )
        onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isOpen, onClose, triggerRef]);
  useEffect(() => {
    if (!isOpen) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [isOpen, onClose]);
  const handleNavigate = useCallback(
    (path: string) => {
      const tab = path === '/dashboard' ? 'profile' : path.replace(/^\//, '');
      router.push(`/dashboard?tab=${tab}`);
      onClose();
    },
    [router, onClose],
  );
  const handleLogout = useCallback(() => {
    void logout();
    onClose();
    router.push('/');
  }, [logout, router, onClose]);
  const authUser = user as
    (typeof user & { picture?: { url?: string }; firstName?: string; lastName?: string }) | null;
  return (
    <>
      <AnimatePresence>
        {isOpen && (
          <motion.div
            ref={dropdownRef}
            variants={dropdownVariants(dropUp)}
            initial="hidden"
            animate="visible"
            exit="exit"
            className={`absolute right-0 w-56 rounded-2xl overflow-hidden z-50 bg-white border border-black/8 ${dropUp ? 'bottom-[calc(100%+10px)]' : 'top-[calc(100%+10px)]'}`}
            role="menu"
            aria-label="Profile menu"
          >
            <div className="px-4 pt-4 pb-3 border-b border-black/6 bg-secondary/30">
              <div className="flex items-center gap-2.5">
                {authUser?.picture?.url ? (
                  <img
                    src={authUser.picture.url}
                    alt="Profile"
                    className="w-8 h-8 rounded-full object-cover"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center">
                    <User size={15} />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[11px] text-black/35">Signed in as</p>
                  <p className="text-[13px] font-heading text-primary truncate">
                    {authUser?.fullName ||
                      (authUser?.firstName
                        ? `${authUser.firstName} ${authUser.lastName || ''}`.trim()
                        : authUser?.email || authUser?.phoneNumber || 'User')}
                  </p>
                </div>
              </div>
            </div>
            <div className="py-1.5">
              {MENU_ITEMS.map(({ label, path, icon: Icon }, index) => (
                <motion.button
                  key={label}
                  type="button"
                  role="menuitem"
                  onClick={() => handleNavigate(path)}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-black/65 hover:text-primary hover:bg-secondary/40"
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.05 }}
                >
                  <Icon size={14} />
                  {label}
                </motion.button>
              ))}
            </div>
            <div className="border-t border-black/6 py-1.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => setIsLogoutOpen(true)}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-500 hover:bg-red-50"
              >
                <LogOut size={14} />
                Logout
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <LogoutConfirm isOpen={isLogoutOpen} onClose={() => setIsLogoutOpen(false)} onConfirm={handleLogout} />
    </>
  );
}
