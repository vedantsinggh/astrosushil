'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthStore } from '../../store/useAuthStore';

export default function ProtectedRouteClient({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const authInitialized = useAuthStore((state) => state.authInitialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  useEffect(() => {
    if (authInitialized && !isAuthenticated) {
      const from = pathname || '/dashboard';
      router.replace(`/login/?from=${encodeURIComponent(from)}`);
    }
  }, [authInitialized, isAuthenticated, pathname, router]);

  if (!authInitialized || !isAuthenticated) {
    return (
      <div
        className="min-h-[40vh] flex items-center justify-center bg-white"
        role="status"
        aria-live="polite"
      >
        <span className="w-7 h-7 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
        <span className="sr-only">Checking your session</span>
      </div>
    );
  }

  return <>{children}</>;
}
