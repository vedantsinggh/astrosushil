'use client';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Lock, LogIn, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
interface Props {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  message?: string;
  redirectTo?: string;
}
export default function LoginRequiredModal({
  isOpen,
  onClose,
  title = 'Login Required',
  message = 'Please login to continue and unlock all features.',
  redirectTo = '/dashboard/',
}: Props): React.JSX.Element | null {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  useEffect(() => {
    if (!isOpen) return;
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = old;
    };
  }, [isOpen]);
  const from = `${pathname}${params?.toString() ? `?${params.toString()}` : ''}`;
  const login = () => {
    onClose();
    router.push(`${redirectTo}${redirectTo.includes('?') ? '&' : '?'}from=${encodeURIComponent(from)}`);
  };
  const root = typeof document === 'undefined' ? null : document.body;
  return root
    ? createPortal(
        <AnimatePresence>
          {isOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-xs px-4"
              onClick={(event) => {
                if (event.target === event.currentTarget) onClose();
              }}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.88, y: 24 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.92, y: 16 }}
                className="relative w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden"
              >
                <div className="h-1 bg-primary" />
                <button
                  onClick={onClose}
                  className="absolute top-4 right-4 w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center"
                  aria-label="Close modal"
                >
                  <X size={16} />
                </button>
                <div className="px-7 pt-8 pb-7 flex flex-col items-center text-center gap-4">
                  <div className="w-16 h-16 rounded-2xl bg-primary flex items-center justify-center">
                    <Lock className="w-7 h-7 text-white" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-gray-900">{title}</h2>
                    <p className="text-sm text-gray-500 leading-relaxed">{message}</p>
                  </div>
                  <div className="flex gap-3 w-full">
                    <button
                      onClick={onClose}
                      className="flex-1 py-2.5 rounded-xl border-2 border-gray-200 text-gray-600 text-sm font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={login}
                      className="flex-1 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold flex items-center justify-center gap-2"
                    >
                      <LogIn size={16} />
                      Login
                    </button>
                  </div>
                  <p className="text-xs text-gray-400">
                    Don't have an account?{' '}
                    <button
                      onClick={() => {
                        onClose();
                        router.push(`/register/?from=${encodeURIComponent(from)}`);
                      }}
                      className="text-primary font-medium"
                    >
                      Sign up free
                    </button>
                  </p>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        root,
      )
    : null;
}
