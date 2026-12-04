import type {
  EntitlementStatus,
  Webinar,
  WebinarAccessType,
  WebinarEntitlement,
  WebinarLifecycleStatus,
  WebinarPublicationStatus,
} from '@prisma/client';
import { ConflictError, ValidationError } from '../../errors/app-error';
import type { WebinarAccessDecision, WebinarDiscoveryStatusFilter, WebinarJoinAvailabilityDto } from './webinars.types';

const APPROVED_ZOOM_PATH_RE = /^\/(j|w|s|my)\/[A-Za-z0-9._-]+/i;
const APPROVED_RECORDING_HOSTS = [
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'vimeo.com',
  'player.vimeo.com',
  'zoom.us',
  'cloudflarestream.com',
];

export function isApprovedZoomUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    const isZoomHost =
      host === 'zoom.us' ||
      host.endsWith('.zoom.us') ||
      host === 'zoom.gov' ||
      host.endsWith('.zoom.gov');
    if (!isZoomHost) return false;
    return APPROVED_ZOOM_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function assertValidZoomMeetingUrl(url: string | null | undefined): void {
  if (!url) return;
  if (!isApprovedZoomUrl(url)) {
    throw new ValidationError(
      'Zoom meeting URL must be a valid HTTPS Zoom link (e.g. https://zoom.us/j/...)',
      [{ field: 'zoomMeetingUrl', message: 'Must be an HTTPS Zoom meeting URL' }]
    );
  }
}

export function isApprovedRecordingUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      APPROVED_RECORDING_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)) ||
      host.endsWith('.r2.cloudflarestorage.com') ||
      host.endsWith('.amazonaws.com')
    ) {
      return true;
    }
    const configuredBase = process.env.STORAGE_PUBLIC_BASE_URL;
    if (configuredBase) {
      try {
        const baseHost = new URL(configuredBase).hostname.toLowerCase();
        if (host === baseHost) return true;
      } catch {
        // Ignore malformed env
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function assertValidRecordingUrl(url: string | null | undefined): void {
  if (!url) return;
  if (!isApprovedRecordingUrl(url)) {
    throw new ValidationError(
      'Recording URL must use HTTPS and belong to an approved hosting provider (Zoom, YouTube, Vimeo, Cloudflare Stream, or configured storage)',
      [{ field: 'recordingUrl', message: 'Unapproved recording URL or insecure scheme' }]
    );
  }
}

export function getJoinWindowConfig(): { openBeforeMinutes: number; closeAfterMinutes: number } {
  const openRaw = Number(process.env.WEBINAR_JOIN_OPEN_BEFORE_MINUTES);
  const closeRaw = Number(process.env.WEBINAR_JOIN_CLOSE_AFTER_MINUTES);
  return {
    openBeforeMinutes: Number.isFinite(openRaw) && openRaw >= 0 ? Math.floor(openRaw) : 30,
    closeAfterMinutes: Number.isFinite(closeRaw) && closeRaw >= 0 ? Math.floor(closeRaw) : 30,
  };
}

export function evaluateJoinAvailability(
  webinar: Pick<Webinar, 'scheduledStartAt' | 'durationMinutes' | 'lifecycleStatus' | 'zoomMeetingUrl'>,
  now: Date = new Date()
): WebinarJoinAvailabilityDto {
  const { openBeforeMinutes, closeAfterMinutes } = getJoinWindowConfig();
  const opensAt = new Date(webinar.scheduledStartAt.getTime() - openBeforeMinutes * 60_000);
  const closesAt = new Date(
    webinar.scheduledStartAt.getTime() + (webinar.durationMinutes + closeAfterMinutes) * 60_000
  );

  if (webinar.lifecycleStatus === 'CANCELLED') {
    return {
      status: 'CANCELLED',
      canJoin: false,
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
      message: 'This webinar has been cancelled.',
    };
  }

  if (webinar.lifecycleStatus === 'COMPLETED') {
    return {
      status: 'COMPLETED',
      canJoin: false,
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
      message: 'This webinar has already ended.',
    };
  }

  if (!webinar.zoomMeetingUrl) {
    return {
      status: 'UNAVAILABLE',
      canJoin: false,
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
      message: 'The meeting link is not configured yet.',
    };
  }

  if (webinar.lifecycleStatus === 'LIVE') {
    return {
      status: 'JOINABLE',
      canJoin: true,
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
      message: 'Webinar is live now. You can join.',
    };
  }

  // SCHEDULED
  if (now.getTime() < opensAt.getTime()) {
    return {
      status: 'NOT_YET_AVAILABLE',
      canJoin: false,
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
      message: `Joining opens ${openBeforeMinutes} minutes before the scheduled start time.`,
    };
  }

  if (now.getTime() > closesAt.getTime()) {
    return {
      status: 'COMPLETED',
      canJoin: false,
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
      message: 'The joining window for this scheduled session has closed.',
    };
  }

  return {
    status: 'JOINABLE',
    canJoin: true,
    opensAt: opensAt.toISOString(),
    closesAt: closesAt.toISOString(),
    message: 'Joining window is open.',
  };
}

/**
 * Allowed explicit lifecycle transitions.
 * Webinars are never auto-promoted to LIVE merely because `scheduledStartAt` has passed.
 */
export const VALID_LIFECYCLE_TRANSITIONS: Readonly<
  Record<WebinarLifecycleStatus, readonly WebinarLifecycleStatus[]>
> = {
  SCHEDULED: ['LIVE', 'CANCELLED'],
  LIVE: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function isValidLifecycleTransition(
  from: WebinarLifecycleStatus,
  to: WebinarLifecycleStatus
): boolean {
  if (from === to) return true;
  return VALID_LIFECYCLE_TRANSITIONS[from].includes(to);
}

export function assertValidLifecycleTransition(
  from: WebinarLifecycleStatus,
  to: WebinarLifecycleStatus
): void {
  if (!isValidLifecycleTransition(from, to)) {
    throw new ConflictError(`Invalid webinar lifecycle transition from ${from} to ${to}`);
  }
}

export function isValidIanaTimezone(timezone: string): boolean {
  if (!timezone || typeof timezone !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function assertValidTimezone(timezone: string): void {
  if (!isValidIanaTimezone(timezone)) {
    throw new ValidationError(`Invalid IANA timezone: ${timezone}`, [
      { field: 'timezone', message: 'Must be a valid IANA timezone (e.g. Asia/Kolkata, UTC)' },
    ]);
  }
}

export function assertPricingConsistent(accessType: WebinarAccessType, pricePaise: number): void {
  if (!Number.isInteger(pricePaise) || pricePaise < 0) {
    throw new ValidationError('Price must be a non-negative integer in minor units (paise)', [
      { field: 'pricePaise', message: 'Price must be a non-negative integer' },
    ]);
  }
  if (accessType === 'FREE' && pricePaise !== 0) {
    throw new ValidationError('Free webinars must have pricePaise equal to 0', [
      { field: 'pricePaise', message: 'Free webinars cannot have a non-zero price' },
    ]);
  }
  if (accessType === 'PAID' && pricePaise <= 0) {
    throw new ValidationError('Paid webinars must have pricePaise greater than 0', [
      { field: 'pricePaise', message: 'Paid webinars must have a positive price in paise' },
    ]);
  }
}

export function assertSalesDeadlineValid(
  scheduledStartAt: Date,
  salesDeadlineAt: Date | null | undefined
): void {
  if (salesDeadlineAt && salesDeadlineAt.getTime() > scheduledStartAt.getTime()) {
    throw new ValidationError('Sales deadline cannot be after the scheduled start time', [
      { field: 'salesDeadlineAt', message: 'Sales deadline must be on or before scheduledStartAt' },
    ]);
  }
}

export function assertScheduledStartInFuture(scheduledStartAt: Date, now: Date = new Date()): void {
  if (scheduledStartAt.getTime() <= now.getTime()) {
    throw new ValidationError('Scheduled date and time cannot be in the past', [
      { field: 'scheduledStartAt', message: 'Scheduled start time must be in the future' },
    ]);
  }
}

export function assertCanPublishWebinar(
  webinar: Pick<
    Webinar,
    | 'publicationStatus'
    | 'lifecycleStatus'
    | 'accessType'
    | 'pricePaise'
    | 'durationMinutes'
    | 'timezone'
    | 'scheduledStartAt'
    | 'salesDeadlineAt'
  >
): void {
  if (webinar.publicationStatus === 'ARCHIVED') {
    throw new ConflictError('Archived webinars cannot be published');
  }
  if (webinar.lifecycleStatus === 'CANCELLED') {
    throw new ConflictError('Cancelled webinars cannot be published');
  }
  if (webinar.durationMinutes <= 0) {
    throw new ValidationError('Webinar duration must be greater than 0 minutes');
  }
  assertValidTimezone(webinar.timezone);
  assertPricingConsistent(webinar.accessType, webinar.pricePaise);
  assertSalesDeadlineValid(webinar.scheduledStartAt, webinar.salesDeadlineAt);
}

export function assertCanCancelWebinar(
  webinar: Pick<Webinar, 'lifecycleStatus'>
): void {
  if (webinar.lifecycleStatus === 'CANCELLED') {
    throw new ConflictError('Webinar is already cancelled');
  }
  if (webinar.lifecycleStatus === 'COMPLETED') {
    throw new ConflictError('Completed webinars cannot be cancelled');
  }
  assertValidLifecycleTransition(webinar.lifecycleStatus, 'CANCELLED');
}

export function mapDiscoveryStatusToLifecycle(
  status?: WebinarDiscoveryStatusFilter
): WebinarLifecycleStatus | undefined {
  switch (status) {
    case 'upcoming':
      return 'SCHEDULED';
    case 'ongoing':
      return 'LIVE';
    case 'completed':
      return 'COMPLETED';
    default:
      return undefined;
  }
}

/**
 * Pure access-policy evaluation for a webinar.
 * Free webinars grant access without requiring a registration or entitlement record.
 * Paid webinars require an ACTIVE WebinarEntitlement.
 */
export function evaluateWebinarAccess(
  webinar: {
    publicationStatus: WebinarPublicationStatus;
    lifecycleStatus: WebinarLifecycleStatus;
    accessType: WebinarAccessType;
  },
  userId: string | undefined,
  entitlement: Pick<WebinarEntitlement, 'status' | 'source'> | null | undefined
): WebinarAccessDecision {
  const entitlementStatus: EntitlementStatus | null = entitlement?.status ?? null;
  const entitlementSource = entitlement?.source ?? null;

  if (webinar.publicationStatus !== 'PUBLISHED') {
    return {
      hasAccess: false,
      reason: 'NOT_PUBLISHED',
      entitlementStatus,
      entitlementSource,
    };
  }

  if (webinar.lifecycleStatus === 'CANCELLED') {
    return {
      hasAccess: false,
      reason: 'CANCELLED',
      entitlementStatus,
      entitlementSource,
    };
  }

  if (webinar.accessType === 'FREE') {
    return {
      hasAccess: true,
      reason: 'FREE_WEBINAR',
      entitlementStatus,
      entitlementSource,
    };
  }

  if (!userId) {
    return {
      hasAccess: false,
      reason: 'AUTHENTICATION_REQUIRED',
      entitlementStatus,
      entitlementSource,
    };
  }

  if (entitlement && entitlement.status === 'ACTIVE') {
    return {
      hasAccess: true,
      reason: 'ENTITLED',
      entitlementStatus: entitlement.status,
      entitlementSource: entitlement.source,
    };
  }

  return {
    hasAccess: false,
    reason: 'PAYMENT_REQUIRED',
    entitlementStatus,
    entitlementSource,
  };
}
