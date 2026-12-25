type ViteImportMeta = ImportMeta & {
  env?: Record<string, string | undefined>;
};

const env = (import.meta as ViteImportMeta).env ?? {};

/** Resolves the backend API base URL without falling back to production during a server build. */
export function resolveApiBaseUrl(): string {
  const configured = env.VITE_API_URL;
  if (configured && !configured.startsWith('%')) return configured.replace(/\/+$/, '');
  if (env.VITE_DEPLOY_ENV === 'testing') return '/api/v1';
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return 'http://localhost:3000/api/v1';
    return 'https://api.astrosushil.com/api/v1';
  }
  return 'http://localhost:3000/api/v1';
}

export const API_BASE_URL = resolveApiBaseUrl();
