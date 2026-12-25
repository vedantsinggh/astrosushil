import type { ApiEnvelope, BlogSummary, SeoPage } from './contracts';

const siteOrigin = 'https://astrosushil.com';

export function getServerApiBaseUrl(): string | null {
  const value = process.env.ASTRO_API_BASE_URL?.trim();
  return value ? value.replace(/\/+$/, '') : null;
}

export function getPublicApiBaseUrl(): string {
  const value = process.env.NEXT_PUBLIC_API_URL?.trim();
  return value ? value.replace(/\/+$/, '') : '/api/v1';
}

async function getJson<T>(path: string, revalidateSeconds: number): Promise<T | null> {
  const baseUrl = getServerApiBaseUrl();
  if (!baseUrl) return null;

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      next: { revalidate: revalidateSeconds },
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as T | ApiEnvelope<T>;
    if (payload && typeof payload === 'object' && 'data' in payload) {
      return (payload as ApiEnvelope<T>).data ?? null;
    }
    return payload as T;
  } catch {
    return null;
  }
}

export type ServerResourceResult<T> =
  | { status: 'ok'; data: T }
  | { status: 'missing'; statusCode: 404 }
  | { status: 'failed'; statusCode: number; message: string }
  | { status: 'unavailable'; message: string };

async function getResource<T>(path: string, revalidateSeconds = 300): Promise<ServerResourceResult<T>> {
  const baseUrl = getServerApiBaseUrl();
  if (!baseUrl) return { status: 'unavailable', message: 'ASTRO_API_BASE_URL is not configured' };

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      next: { revalidate: revalidateSeconds },
      headers: { Accept: 'application/json' },
    });
    if (response.status === 404) return { status: 'missing', statusCode: 404 };
    if (!response.ok)
      return {
        status: 'failed',
        statusCode: response.status,
        message: `API request failed with HTTP ${response.status}`,
      };

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { status: 'failed', statusCode: 502, message: 'API returned malformed JSON' };
    }
    if (!payload || typeof payload !== 'object')
      return { status: 'failed', statusCode: 502, message: 'API returned malformed data' };
    const data = 'data' in payload ? (payload as { data?: T }).data : (payload as T);
    if (data == null)
      return { status: 'failed', statusCode: 502, message: 'API response did not contain data' };
    return { status: 'ok', data };
  } catch {
    return { status: 'unavailable', message: 'API request could not be completed' };
  }
}

export function getCourseDetails(slug: string): Promise<ServerResourceResult<unknown>> {
  return getResource(`/courses/${encodeURIComponent(slug)}`);
}

export function getProductDetails(slug: string): Promise<ServerResourceResult<unknown>> {
  return getResource(`/products/slug/${encodeURIComponent(slug)}`);
}

export function getCategoryDetails(slug: string): Promise<ServerResourceResult<unknown>> {
  return getResource(`/categories/${encodeURIComponent(slug)}`);
}

export function getWebinarDetails(slugOrId: string): Promise<ServerResourceResult<unknown>> {
  return getResource(`/webinars/${encodeURIComponent(slugOrId)}`);
}

export function getWebinarSeriesDetails(slugOrId: string): Promise<ServerResourceResult<unknown>> {
  return getResource(`/webinar-series/${encodeURIComponent(slugOrId)}`);
}

export function getConsultationDetails(id: string): Promise<ServerResourceResult<unknown>> {
  return getResource(`/consultation/types/${encodeURIComponent(id)}`);
}

export function getReportDetails(slug: string): Promise<ServerResourceResult<unknown>> {
  return getResource(`/report/slug/${encodeURIComponent(slug)}`);
}

export function siteUrl(path = '/'): string {
  const normalizedPath = path === '/' ? '/' : path.replace(/\/+$/, '');
  return new URL(normalizedPath, siteOrigin).toString();
}

export function getSeoPage(name: string): Promise<SeoPage | null> {
  return getJson<SeoPage>(`/seo/${encodeURIComponent(name)}`, 300);
}

export function getBlogBySlug(slug: string): Promise<BlogSummary | null> {
  return getJson<BlogSummary>(`/blogs/slug/${encodeURIComponent(slug)}`, 300);
}

export type BannerButton = {
  text: string;
  link: string;
};

export type HomeBanner = {
  id: string;
  title: string | null;
  subtitle: string | null;
  description: string | null;
  image: string | null;
  buttons: BannerButton[];
  order: number;
};

export async function getHomeBanners(): Promise<HomeBanner[]> {
  const data = await getJson<{ sliders?: unknown }>(`/banners/frontend?page=home`, 300);
  if (!data || !Array.isArray(data.sliders)) return [];

  return data.sliders.flatMap((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];

    const banner = value as Record<string, unknown>;
    const buttons = Array.isArray(banner.buttons)
      ? banner.buttons.flatMap((button) => {
          if (!button || typeof button !== 'object' || Array.isArray(button)) return [];

          const record = button as Record<string, unknown>;
          return typeof record.text === 'string' && typeof record.link === 'string'
            ? [{ text: record.text, link: record.link }]
            : [];
        })
      : [];

    if (typeof banner.id !== 'string' || typeof banner.order !== 'number') return [];

    return [
      {
        id: banner.id,
        title: typeof banner.title === 'string' ? banner.title : null,
        subtitle: typeof banner.subtitle === 'string' ? banner.subtitle : null,
        description: typeof banner.description === 'string' ? banner.description : null,
        image: typeof banner.image === 'string' ? banner.image : null,
        buttons,
        order: banner.order,
      },
    ];
  });
}
