import { apiFetch } from '../api-client';

export type WebinarAccessType = 'FREE' | 'PAID';
export type WebinarPublicationStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type WebinarLifecycleStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'CANCELLED';
export type WebinarRecordingType = 'MP4' | 'HLS' | 'YOUTUBE' | 'ZOOM_CLOUD' | 'STORAGE_FILE';
export type WebinarRecordingVisibility = 'PUBLIC' | 'ENTITLED_ONLY' | 'PRIVATE';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminWebinarItem {
  id: string;
  title: string;
  slug: string;
  shortDescription: string;
  detailedDescription: string;
  bannerImageUrl: string | null;
  bannerImageKey: string | null;
  speakerName: string;
  speakerDescription: string | null;
  scheduledStartAt: string;
  durationMinutes: number;
  timezone: string;
  zoomMeetingUrl: string | null;
  accessType: WebinarAccessType;
  pricePaise: number;
  currency: string;
  salesDeadlineAt: string | null;
  publicationStatus: WebinarPublicationStatus;
  lifecycleStatus: WebinarLifecycleStatus;
  publishedAt: string | null;
  cancelledAt: string | null;
  entitlementCount: number;
  recordingCount: number;
  series: Array<{ id: string; title: string; slug: string; sessionOrder: number }>;
  createdAt: string;
  updatedAt: string;
}

export interface WebinarDashboardStats {
  totalWebinars: number;
  publishedWebinars: number;
  upcomingWebinars: number;
  liveWebinars: number;
  completedWebinars: number;
  cancelledWebinars: number;
  totalPaidPurchases: number;
  totalRevenuePaise: number;
  availableRecordings: number;
}

export interface WebinarAnalyticsData {
  summary: {
    totalPurchases: number;
    totalRevenuePaise: number;
    freeCount: number;
    paidCount: number;
    completedWithRecordings: number;
    completedTotal: number;
  };
  revenueByWebinar: Array<{
    webinarId: string;
    title: string;
    purchases: number;
    revenuePaise: number;
  }>;
  revenueOverTime: Array<{
    date: string;
    purchases: number;
    revenuePaise: number;
  }>;
}

export interface AdminWebinarSeriesItem {
  id: string;
  title: string;
  slug: string;
  description: string;
  bannerImageUrl: string | null;
  bannerImageKey: string | null;
  publicationStatus: WebinarPublicationStatus;
  sessionCount: number;
  sessions: Array<{
    id: string;
    sessionOrder: number;
    webinarId: string;
    webinar: {
      id: string;
      title: string;
      slug: string;
      scheduledStartAt: string;
      publicationStatus: WebinarPublicationStatus;
      lifecycleStatus: WebinarLifecycleStatus;
      accessType: WebinarAccessType;
      pricePaise: number;
    };
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface AdminWebinarPurchaseItem {
  orderId: string;
  webinarId: string;
  webinarTitle: string;
  user: {
    id: string;
    fullName: string | null;
    email: string | null;
    phoneNumber: string | null;
  };
  paymentReference: string;
  amountPaise: number;
  currency: string;
  orderStatus: string;
  paymentStatus: string;
  entitlementStatus: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | null;
  entitlementSource: string | null;
  purchasedAt: string;
}

export interface AdminWebinarRecordingItem {
  id: string;
  webinarId: string;
  webinarTitle: string;
  webinarLifecycleStatus: WebinarLifecycleStatus;
  title: string;
  recordingUrl: string | null;
  storageKey: string | null;
  recordingType: WebinarRecordingType;
  visibility: WebinarRecordingVisibility;
  createdAt: string;
  updatedAt: string;
}

function qs(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== '') search.set(key, String(val));
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

export async function fetchWebinarStats(): Promise<WebinarDashboardStats> {
  const res = await apiFetch<{ data: WebinarDashboardStats }>('/api/v1/admin/webinars/stats');
  return res.data;
}

export async function fetchWebinarAnalytics(): Promise<WebinarAnalyticsData> {
  const res = await apiFetch<{ data: WebinarAnalyticsData }>('/api/v1/admin/webinars/analytics');
  return res.data;
}

export async function fetchAdminWebinars(params: {
  page?: number;
  limit?: number;
  search?: string;
  publicationStatus?: string;
  lifecycleStatus?: string;
  accessType?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}): Promise<{ items: AdminWebinarItem[]; pagination: PaginationMeta }> {
  const res = await apiFetch<{ data: { items: AdminWebinarItem[]; pagination: PaginationMeta } }>(
    `/api/v1/admin/webinars${qs(params)}`
  );
  return res.data;
}

export async function fetchAdminWebinar(id: string): Promise<AdminWebinarItem> {
  const res = await apiFetch<{ data: { webinar: AdminWebinarItem } }>(`/api/v1/admin/webinars/${id}`);
  return res.data.webinar;
}

export async function createWebinar(payload: Record<string, unknown>): Promise<AdminWebinarItem> {
  const res = await apiFetch<{ data: { webinar: AdminWebinarItem } }>('/api/v1/admin/webinars', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data.webinar;
}

export async function updateWebinar(id: string, payload: Record<string, unknown>): Promise<AdminWebinarItem> {
  const res = await apiFetch<{ data: { webinar: AdminWebinarItem } }>(`/api/v1/admin/webinars/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.data.webinar;
}

export async function deleteWebinar(id: string): Promise<{ deleted: boolean; archived: boolean }> {
  const res = await apiFetch<{ data: { deleted: boolean; archived: boolean } }>(`/api/v1/admin/webinars/${id}`, {
    method: 'DELETE',
  });
  return res.data;
}

export async function publishWebinar(id: string): Promise<AdminWebinarItem> {
  const res = await apiFetch<{ data: { webinar: AdminWebinarItem } }>(`/api/v1/admin/webinars/${id}/publish`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return res.data.webinar;
}

export async function unpublishWebinar(id: string): Promise<AdminWebinarItem> {
  const res = await apiFetch<{ data: { webinar: AdminWebinarItem } }>(`/api/v1/admin/webinars/${id}/unpublish`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return res.data.webinar;
}

export async function cancelWebinar(id: string): Promise<AdminWebinarItem> {
  const res = await apiFetch<{ data: { webinar: AdminWebinarItem } }>(`/api/v1/admin/webinars/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return res.data.webinar;
}

export async function fetchAdminSeries(params: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<{ items: AdminWebinarSeriesItem[]; pagination: PaginationMeta }> {
  const res = await apiFetch<{ data: { items: AdminWebinarSeriesItem[]; pagination: PaginationMeta } }>(
    `/api/v1/admin/webinar-series${qs(params)}`
  );
  return res.data;
}

export async function createSeries(payload: Record<string, unknown>): Promise<AdminWebinarSeriesItem> {
  const res = await apiFetch<{ data: { series: AdminWebinarSeriesItem } }>('/api/v1/admin/webinar-series', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data.series;
}

export async function updateSeries(id: string, payload: Record<string, unknown>): Promise<AdminWebinarSeriesItem> {
  const res = await apiFetch<{ data: { series: AdminWebinarSeriesItem } }>(`/api/v1/admin/webinar-series/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.data.series;
}

export async function deleteSeries(id: string): Promise<{ deleted: boolean }> {
  const res = await apiFetch<{ data: { deleted: boolean } }>(`/api/v1/admin/webinar-series/${id}`, {
    method: 'DELETE',
  });
  return res.data;
}

export async function publishSeries(id: string): Promise<void> {
  await apiFetch(`/api/v1/admin/webinar-series/${id}/publish`, { method: 'POST', body: JSON.stringify({}) });
}

export async function unpublishSeries(id: string): Promise<void> {
  await apiFetch(`/api/v1/admin/webinar-series/${id}/unpublish`, { method: 'POST', body: JSON.stringify({}) });
}

export async function addSeriesSession(seriesId: string, webinarId: string, sessionOrder: number): Promise<void> {
  await apiFetch(`/api/v1/admin/webinar-series/${seriesId}/sessions`, {
    method: 'POST',
    body: JSON.stringify({ webinarId, sessionOrder }),
  });
}

export async function removeSeriesSession(seriesId: string, sessionId: string): Promise<void> {
  await apiFetch(`/api/v1/admin/webinar-series/${seriesId}/sessions/${sessionId}`, { method: 'DELETE' });
}

export async function reorderSeriesSessions(seriesId: string, sessionIds: string[]): Promise<void> {
  await apiFetch(`/api/v1/admin/webinar-series/${seriesId}/sessions/reorder`, {
    method: 'PUT',
    body: JSON.stringify({ sessionIds }),
  });
}

export async function fetchWebinarPurchases(params: {
  page?: number;
  limit?: number;
  webinarId?: string;
  paymentStatus?: string;
  entitlementStatus?: string;
  from?: string;
  to?: string;
}): Promise<{ items: AdminWebinarPurchaseItem[]; pagination: PaginationMeta }> {
  const res = await apiFetch<{ data: { items: AdminWebinarPurchaseItem[]; pagination: PaginationMeta } }>(
    `/api/v1/admin/webinars/purchases${qs(params)}`
  );
  return res.data;
}

export async function fetchWebinarRecordings(params: {
  page?: number;
  limit?: number;
  webinarId?: string;
  visibility?: string;
}): Promise<{ items: AdminWebinarRecordingItem[]; pagination: PaginationMeta }> {
  const res = await apiFetch<{ data: { items: AdminWebinarRecordingItem[]; pagination: PaginationMeta } }>(
    `/api/v1/admin/webinars/recordings${qs(params)}`
  );
  return res.data;
}

export async function createWebinarRecording(webinarId: string, payload: Record<string, unknown>): Promise<void> {
  await apiFetch(`/api/v1/admin/webinars/${webinarId}/recordings`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateWebinarRecording(recordingId: string, payload: Record<string, unknown>): Promise<void> {
  await apiFetch(`/api/v1/admin/webinars/recordings/${recordingId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteWebinarRecording(recordingId: string): Promise<void> {
  await apiFetch(`/api/v1/admin/webinars/recordings/${recordingId}`, { method: 'DELETE' });
}
