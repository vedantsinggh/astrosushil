import { describe, expect, it } from 'vitest';
import {
  assertCanCancelWebinar,
  assertCanPublishWebinar,
  assertPricingConsistent,
  assertSalesDeadlineValid,
  assertValidLifecycleTransition,
  assertValidTimezone,
  evaluateWebinarAccess,
  isApprovedMeetingUrl,
  isValidLifecycleTransition,
  mapDiscoveryStatusToLifecycle,
} from '../../src/modules/webinars/webinars.policy';

describe('Webinar Policy Unit Tests', () => {
  describe('Meeting URL validation', () => {
    it('accepts HTTPS links from any meeting provider', () => {
      expect(isApprovedMeetingUrl('https://zoom.us/j/12345')).toBe(true);
      expect(isApprovedMeetingUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
      expect(isApprovedMeetingUrl('https://teams.microsoft.com/l/meetup-join/xyz')).toBe(true);
      expect(isApprovedMeetingUrl('https://example.com/live')).toBe(true);
    });

    it('rejects non-HTTPS and malformed links', () => {
      expect(isApprovedMeetingUrl('http://zoom.us/j/12345')).toBe(false);
      expect(isApprovedMeetingUrl('javascript:alert(1)')).toBe(false);
      expect(isApprovedMeetingUrl('not a url')).toBe(false);
    });
  });

  describe('Lifecycle transitions', () => {
    it('allows valid transitions: SCHEDULED -> LIVE, SCHEDULED -> CANCELLED, LIVE -> COMPLETED, LIVE -> CANCELLED', () => {
      expect(isValidLifecycleTransition('SCHEDULED', 'LIVE')).toBe(true);
      expect(isValidLifecycleTransition('SCHEDULED', 'CANCELLED')).toBe(true);
      expect(isValidLifecycleTransition('LIVE', 'COMPLETED')).toBe(true);
      expect(isValidLifecycleTransition('LIVE', 'CANCELLED')).toBe(true);
      expect(() => assertValidLifecycleTransition('SCHEDULED', 'LIVE')).not.toThrow();
    });

    it('rejects invalid transitions: SCHEDULED -> COMPLETED, COMPLETED -> LIVE, CANCELLED -> LIVE', () => {
      expect(isValidLifecycleTransition('SCHEDULED', 'COMPLETED')).toBe(false);
      expect(isValidLifecycleTransition('COMPLETED', 'LIVE')).toBe(false);
      expect(isValidLifecycleTransition('COMPLETED', 'CANCELLED')).toBe(false);
      expect(isValidLifecycleTransition('CANCELLED', 'SCHEDULED')).toBe(false);
      expect(isValidLifecycleTransition('CANCELLED', 'LIVE')).toBe(false);
      expect(() => assertValidLifecycleTransition('SCHEDULED', 'COMPLETED')).toThrow(/Invalid webinar lifecycle transition/);
      expect(() => assertValidLifecycleTransition('COMPLETED', 'LIVE')).toThrow(/Invalid webinar lifecycle transition/);
      expect(() => assertValidLifecycleTransition('CANCELLED', 'LIVE')).toThrow(/Invalid webinar lifecycle transition/);
    });
  });

  describe('Timezone & pricing & deadline validation', () => {
    it('accepts valid IANA timezones and rejects invalid ones', () => {
      expect(() => assertValidTimezone('Asia/Kolkata')).not.toThrow();
      expect(() => assertValidTimezone('America/New_York')).not.toThrow();
      expect(() => assertValidTimezone('UTC')).not.toThrow();
      expect(() => assertValidTimezone('Invalid/Timezone_XYZ')).toThrow(/Invalid IANA timezone/);
    });

    it('enforces integer pricing rules for FREE and PAID webinars', () => {
      expect(() => assertPricingConsistent('FREE', 0)).not.toThrow();
      expect(() => assertPricingConsistent('PAID', 49900)).not.toThrow();
      expect(() => assertPricingConsistent('FREE', 100)).toThrow(/Free webinars must have pricePaise equal to 0/);
      expect(() => assertPricingConsistent('PAID', 0)).toThrow(/Paid webinars must have pricePaise greater than 0/);
      expect(() => assertPricingConsistent('PAID', 99.5)).toThrow(/non-negative integer/);
    });

    it('rejects salesDeadlineAt after scheduledStartAt', () => {
      const start = new Date('2026-12-10T10:00:00Z');
      const before = new Date('2026-12-09T10:00:00Z');
      const after = new Date('2026-12-11T10:00:00Z');
      expect(() => assertSalesDeadlineValid(start, before)).not.toThrow();
      expect(() => assertSalesDeadlineValid(start, start)).not.toThrow();
      expect(() => assertSalesDeadlineValid(start, after)).toThrow(/Sales deadline/);
    });
  });

  describe('Publication and cancellation guards', () => {
    const baseWebinar = {
      publicationStatus: 'DRAFT' as const,
      lifecycleStatus: 'SCHEDULED' as const,
      accessType: 'FREE' as const,
      pricePaise: 0,
      durationMinutes: 60,
      timezone: 'Asia/Kolkata',
      scheduledStartAt: new Date('2026-12-15T14:00:00Z'),
      salesDeadlineAt: null,
    };

    it('prevents publishing ARCHIVED or CANCELLED webinars', () => {
      expect(() => assertCanPublishWebinar(baseWebinar)).not.toThrow();
      expect(() => assertCanPublishWebinar({ ...baseWebinar, publicationStatus: 'ARCHIVED' })).toThrow(/Archived/);
      expect(() => assertCanPublishWebinar({ ...baseWebinar, lifecycleStatus: 'CANCELLED' })).toThrow(/Cancelled/);
    });

    it('prevents cancelling COMPLETED or already CANCELLED webinars', () => {
      expect(() => assertCanCancelWebinar({ lifecycleStatus: 'SCHEDULED' })).not.toThrow();
      expect(() => assertCanCancelWebinar({ lifecycleStatus: 'LIVE' })).not.toThrow();
      expect(() => assertCanCancelWebinar({ lifecycleStatus: 'COMPLETED' })).toThrow(/Completed/);
      expect(() => assertCanCancelWebinar({ lifecycleStatus: 'CANCELLED' })).toThrow(/already cancelled/);
    });
  });

  describe('Access policy evaluation', () => {
    it('grants access to published FREE webinars without an entitlement record', () => {
      const decision = evaluateWebinarAccess(
        { publicationStatus: 'PUBLISHED', lifecycleStatus: 'SCHEDULED', accessType: 'FREE' },
        undefined,
        null
      );
      expect(decision).toEqual({
        hasAccess: true,
        reason: 'FREE_WEBINAR',
        entitlementStatus: null,
        entitlementSource: null,
      });
    });

    it('denies access to PAID webinars without an ACTIVE entitlement', () => {
      const unauth = evaluateWebinarAccess(
        { publicationStatus: 'PUBLISHED', lifecycleStatus: 'SCHEDULED', accessType: 'PAID' },
        undefined,
        null
      );
      expect(unauth.hasAccess).toBe(false);
      expect(unauth.reason).toBe('AUTHENTICATION_REQUIRED');

      const noEnt = evaluateWebinarAccess(
        { publicationStatus: 'PUBLISHED', lifecycleStatus: 'SCHEDULED', accessType: 'PAID' },
        'user-1',
        null
      );
      expect(noEnt.hasAccess).toBe(false);
      expect(noEnt.reason).toBe('PAYMENT_REQUIRED');

      const revoked = evaluateWebinarAccess(
        { publicationStatus: 'PUBLISHED', lifecycleStatus: 'SCHEDULED', accessType: 'PAID' },
        'user-1',
        { status: 'REVOKED', source: 'PURCHASE' }
      );
      expect(revoked.hasAccess).toBe(false);
      expect(revoked.reason).toBe('PAYMENT_REQUIRED');
    });

    it('grants access to PAID webinars with an ACTIVE entitlement', () => {
      const entitled = evaluateWebinarAccess(
        { publicationStatus: 'PUBLISHED', lifecycleStatus: 'LIVE', accessType: 'PAID' },
        'user-1',
        { status: 'ACTIVE', source: 'ADMIN_GRANT' }
      );
      expect(entitled).toEqual({
        hasAccess: true,
        reason: 'ENTITLED',
        entitlementStatus: 'ACTIVE',
        entitlementSource: 'ADMIN_GRANT',
      });
    });

    it('denies access when webinar is DRAFT or CANCELLED', () => {
      expect(
        evaluateWebinarAccess(
          { publicationStatus: 'DRAFT', lifecycleStatus: 'SCHEDULED', accessType: 'FREE' },
          'user-1',
          null
        ).reason
      ).toBe('NOT_PUBLISHED');

      expect(
        evaluateWebinarAccess(
          { publicationStatus: 'PUBLISHED', lifecycleStatus: 'CANCELLED', accessType: 'FREE' },
          'user-1',
          null
        ).reason
      ).toBe('CANCELLED');
    });

    it('maps discovery status filters cleanly', () => {
      expect(mapDiscoveryStatusToLifecycle('upcoming')).toBe('SCHEDULED');
      expect(mapDiscoveryStatusToLifecycle('ongoing')).toBe('LIVE');
      expect(mapDiscoveryStatusToLifecycle('completed')).toBe('COMPLETED');
      expect(mapDiscoveryStatusToLifecycle(undefined)).toBeUndefined();
    });
  });
});
