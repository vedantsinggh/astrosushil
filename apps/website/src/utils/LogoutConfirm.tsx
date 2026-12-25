'use client';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { LogOutIcon, X } from 'lucide-react';
interface Props {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
}
export default function LogoutConfirm({ isOpen, onClose, onConfirm }: Props): React.JSX.Element | null {
  useEffect(() => {
    if (!isOpen) return;
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = old;
    };
  }, [isOpen]);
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
                className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden"
              >
                <button
                  onClick={onClose}
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center"
                  aria-label="Close"
                >
                  <X size={16} />
                </button>
                <div className="flex justify-center bg-primary text-white py-2.5 font-semibold">Logout</div>
                <div className="px-7 pt-8 pb-7 flex flex-col items-center text-center gap-4">
                  <div className="w-16 h-16 rounded-2xl bg-primary flex items-center justify-center">
                    <LogOutIcon className="w-7 h-7 text-white rotate-180" />
                  </div>
                  <h2 className="text-2xl font-bold text-primary">Are you sure you want to logout?</h2>
                  <div className="flex gap-3 w-full">
                    <button
                      onClick={onConfirm}
                      className="flex-1 py-2.5 rounded-xl bg-primary text-white text-sm font-medium hover:bg-gold"
                    >
                      Yes
                    </button>
                    <button
                      onClick={onClose}
                      className="flex-1 py-2.5 rounded-xl border-2 border-gray-200 text-gray-600 text-sm font-semibold hover:bg-gold hover:text-white"
                    >
                      No
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        root,
      )
    : null;
}
