'use client';

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { apiFetch, setBrowserCsrfToken } from './api-client';

export interface StaffRoleSummary {
  id: string | null;
  name: string;
  slug: string;
  isSuperAdmin: boolean;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface AdminUser {
  id: string;
  email: string;
  fullName?: string;
  role: 'SUPER_ADMIN' | 'ADMIN' | 'SUPPORT';
  isSuperAdmin?: boolean;
  staffRole?: StaffRoleSummary | null;
  permissions: string[];
}

interface AuthContextType {
  user: AdminUser | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  hasPermission: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const sessionVersion = useRef(0);
  const sessionEnabled = useRef(true);


  useEffect(() => {
    let active = true;
    let running = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    localStorage.removeItem('admin_access_token');
    localStorage.removeItem('admin_user_data');

    const restoreSession = async () => {
      if (!active || running || !sessionEnabled.current) return;
      if (retryTimer) clearTimeout(retryTimer);

      running = true;
      const version = sessionVersion.current;

      try {
        const csrf = await apiFetch<{ csrfToken: string }>('/api/v1/auth/csrf');
        if (!active || version !== sessionVersion.current) return;

        setBrowserCsrfToken(csrf.csrfToken);

        const profile = await apiFetch<AdminUser>('/api/v1/admin/auth/me');

        if (active && version === sessionVersion.current) {
          setUser(profile);
          setIsLoading(false);
        }
      } catch (error) {
        if (!active || version !== sessionVersion.current) return;

        const status = (error as { status?: number })?.status;

        if (status === 401) {
          setUser(null);
          setIsLoading(false);
        } else {
          retryTimer = setTimeout(restoreSession, 5000);
        }
      } finally {
        running = false;
      }
    };

    const onResume = () => {
      if (document.visibilityState === 'visible' &&
          sessionEnabled.current) {
        void restoreSession();
      }
    };

    void restoreSession();

    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('online', onResume);
    window.addEventListener('pageshow', onResume);

    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('online', onResume);
      window.removeEventListener('pageshow', onResume);
    };
  }, []);

  const login = async (email: string, password: string) => {
    sessionEnabled.current = false;
    sessionVersion.current += 1;
    setIsLoading(true);
    try {
      const res = await apiFetch<{
        user: {
          id: string;
          email: string;
          fullName?: string;
          role: 'SUPER_ADMIN' | 'ADMIN' | 'SUPPORT';
          isSuperAdmin?: boolean;
          staffRole?: StaffRoleSummary | null;
        };
        permissions: string[];
        csrfToken: string;
      }>('/api/v1/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      const adminUser: AdminUser = {
        ...res.user,
        isSuperAdmin: res.user.isSuperAdmin,
        staffRole: res.user.staffRole ?? null,
        permissions: res.permissions || [],
      };

      sessionEnabled.current = true;
      setBrowserCsrfToken(res.csrfToken);
      setUser(adminUser);
    } finally {
      setIsLoading(false);
    }
  };

  const logout = () => {
    sessionEnabled.current = false;
    sessionVersion.current += 1;
    apiFetch('/api/v1/admin/auth/logout', { method: 'POST', body: JSON.stringify({}) }).catch(() => {});
    setBrowserCsrfToken(null);
    setUser(null);
  };

  const hasPermissionCheck = (permission: string) => {
    if (!user) return false;
    if (user.isSuperAdmin || user.role === 'SUPER_ADMIN') return true;
    return user.permissions ? user.permissions.includes(permission) : false;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        login,
        logout,
        hasPermission: hasPermissionCheck,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
