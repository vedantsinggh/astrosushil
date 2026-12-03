import type {
  EntitlementStatus,
  Webinar,
  WebinarAccessType,
  WebinarEntitlement,
  WebinarLifecycleStatus,
  WebinarPublicationStatus,
} from '@prisma/client';
import { ConflictError, ValidationError } from '../../errors/app-error';
import type { WebinarAccessDecision, WebinarDiscoveryStatusFilter } from './webinars.types';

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
