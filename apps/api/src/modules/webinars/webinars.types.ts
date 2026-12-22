import type {
  EntitlementSource,
  EntitlementStatus,
  WebinarAccessType,
  WebinarLifecycleStatus,
  WebinarPublicationStatus,
  WebinarRecordingType,
  WebinarRecordingVisibility,
} from '@prisma/client';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}

export type WebinarDiscoveryStatusFilter = 'upcoming' | 'ongoing' | 'completed';

export type WebinarSortField = 'scheduledStartAt' | 'createdAt' | 'pricePaise' | 'title';
export type SortOrder = 'asc' | 'desc';

export interface PublicWebinarSeriesSummary {
  id: string;
  title: string;
  slug: string;
  sessionOrder: number;
}

/**
 * Public webinar representation.
 * Never includes `zoomMeetingUrl` or private recording storage keys.
 */
export interface PublicWebinarDto {
  id: string;
  title: string;
  slug: string;
  shortDescription: string;
  detailedDescription: string;
  bannerImageUrl: string | null;
  speakerName: string;
  speakerDescription: string | null;
  scheduledStartAt: string;
  durationMinutes: number;
  timezone: string;
  accessType: WebinarAccessType;
  pricePaise: number;
  currency: string;
  salesDeadlineAt: string | null;
  publicationStatus: WebinarPublicationStatus;
  lifecycleStatus: WebinarLifecycleStatus;
  publishedAt: string | null;
  series: PublicWebinarSeriesSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminWebinarDto extends PublicWebinarDto {
  bannerImageKey: string | null;
  zoomMeetingUrl: string | null;
  cancelledAt: string | null;
  createdById: string | null;
  entitlementCount: number;
  recordingCount: number;
}

export interface WebinarRecordingDto {
  id: string;
  title: string;
  recordingUrl: string | null;
  recordingType: WebinarRecordingType;
  visibility: WebinarRecordingVisibility;
  createdAt: string;
}

export type WebinarAccessDenialReason =
  | 'NOT_PUBLISHED'
  | 'CANCELLED'
  | 'AUTHENTICATION_REQUIRED'
  | 'PAYMENT_REQUIRED';

export interface WebinarAccessDecision {
  hasAccess: boolean;
  reason: 'FREE_WEBINAR' | 'ENTITLED' | WebinarAccessDenialReason;
  entitlementStatus: EntitlementStatus | null;
  entitlementSource: EntitlementSource | null;
}

export interface WebinarJoinAvailabilityDto {
  status: 'NOT_YET_AVAILABLE' | 'JOINABLE' | 'COMPLETED' | 'CANCELLED' | 'UNAVAILABLE';
  canJoin: boolean;
  opensAt: string;
  closesAt: string;
  message: string;
}

export interface UserWebinarDto extends PublicWebinarDto {
  access: WebinarAccessDecision;
  joinAvailability: WebinarJoinAvailabilityDto;
  zoomMeetingUrl: string | null;
  recordings: WebinarRecordingDto[];
}

export interface PublicWebinarSeriesSessionDto {
  id: string;
  sessionOrder: number;
  webinar: PublicWebinarDto;
}

export interface PublicWebinarSeriesDto {
  id: string;
  title: string;
  slug: string;
  description: string;
  bannerImageUrl: string | null;
  publicationStatus: WebinarPublicationStatus;
  sessionCount: number;
  sessions?: PublicWebinarSeriesSessionDto[];
  createdAt: string;
  updatedAt: string;
}
