import {
  EntitlementSource,
  EntitlementStatus,
  FulfillmentStatus,
  OrderItemType,
  Prisma,
} from '@prisma/client';
import { ConflictError, ForbiddenError, NotFoundError } from '../../errors/app-error';
import { prisma } from '../../services/prisma.service';
import { getUploadedFileSignedUrl } from '../../services/storage/storage-refs';
import { logger } from '../../utils/logger';
import { evaluateJoinAvailability, evaluateWebinarAccess, isApprovedMeetingUrl } from './webinars.policy';
import { webinarsRepository } from './webinars.repository';
import type { WebinarAccessDecision } from './webinars.types';

export type WebinarAccessSource = 'FREE_ACCESS' | 'PAID_PURCHASE' | null;

export interface WebinarAuthorizationResult {
  canAccess: boolean;
  accessSource: WebinarAccessSource;
  decision: WebinarAccessDecision;
}

export const webinarEntitlementService = {
  /**
   * Centralized authorization check: "Can this user access this webinar?"
   * Evaluates authentication, publication status, lifecycle status, free/paid type,
   * active entitlement, and revoked entitlement.
   */
  async canUserAccessWebinar(
    userId: string | undefined,
    webinarIdOrSlug: string
  ): Promise<WebinarAuthorizationResult> {
    const webinar = await webinarsRepository.findPublicWebinarByIdOrSlug(webinarIdOrSlug);
    if (!webinar) {
      return {
        canAccess: false,
        accessSource: null,
        decision: {
          hasAccess: false,
          reason: 'NOT_PUBLISHED',
          entitlementStatus: null,
          entitlementSource: null,
        },
      };
    }

    const entitlement = userId
      ? await prisma.webinarEntitlement.findFirst({
          where: { userId, webinarId: webinar.id },
          orderBy: { grantedAt: 'desc' },
          select: { status: true, source: true },
        })
      : null;

    const decision = evaluateWebinarAccess(webinar, userId, entitlement);
    const accessSource: WebinarAccessSource = !decision.hasAccess
      ? null
      : decision.reason === 'FREE_WEBINAR'
        ? 'FREE_ACCESS'
        : 'PAID_PURCHASE';

    return {
      canAccess: decision.hasAccess,
      accessSource,
      decision,
    };
  },

  /**
   * Returns the protected meeting join link only when the authenticated user is authorized
   * and the webinar is within the configured joining availability window.
   */
  async getJoinLink(userId: string, webinarIdOrSlug: string) {
    const webinar = await webinarsRepository.findPublicWebinarByIdOrSlug(webinarIdOrSlug);
    if (!webinar) {
      throw new NotFoundError('Webinar not found');
    }
    const authz = await this.canUserAccessWebinar(userId, webinar.id);
    if (!authz.canAccess) {
      throw new ForbiddenError(
        authz.decision.reason === 'CANCELLED'
          ? 'This webinar has been cancelled.'
          : 'You do not have access to join this webinar.'
      );
    }

    const availability = evaluateJoinAvailability(webinar);
    if (!availability.canJoin) {
      throw new ConflictError(availability.message);
    }
    if (!webinar.zoomMeetingUrl || !isApprovedMeetingUrl(webinar.zoomMeetingUrl)) {
      throw new ConflictError('A valid meeting link is not available.');
    }

    return {
      webinarId: webinar.id,
      title: webinar.title,
      lifecycleStatus: webinar.lifecycleStatus,
      availability,
      zoomMeetingUrl: webinar.zoomMeetingUrl,
    };
  },

  /**
   * Authorizes and resolves playback URLs (including short-lived signed URLs for private storage)
   * for recordings belonging to a specific webinar.
   */
  async getRecordingAccess(userId: string, webinarIdOrSlug: string, recordingId?: string) {
    const webinar = await webinarsRepository.findPublicWebinarByIdOrSlug(webinarIdOrSlug);
    if (!webinar) {
      throw new NotFoundError('Webinar not found');
    }

    const authz = await this.canUserAccessWebinar(userId, webinar.id);
    if (!authz.canAccess) {
      throw new ForbiddenError(
        authz.decision.reason === 'CANCELLED'
          ? 'Recordings are unavailable for cancelled webinars.'
          : 'You do not have access to recordings for this webinar.'
      );
    }

    const recordings = await prisma.webinarRecording.findMany({
      where: {
        webinarId: webinar.id,
        visibility: { in: ['PUBLIC', 'ENTITLED_ONLY'] },
        ...(recordingId ? { id: recordingId } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });

    if (recordings.length === 0) {
      throw new NotFoundError('No available recording found for this webinar');
    }

    const ttlSeconds = 300;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

    const resolved = await Promise.all(
      recordings.map(async (rec) => {
        let playbackUrl = rec.recordingUrl;
        let isSigned = false;
        if (rec.storageKey) {
          playbackUrl = await getUploadedFileSignedUrl(rec.storageKey, ttlSeconds);
          isSigned = true;
        }
        return {
          id: rec.id,
          title: rec.title,
          recordingType: rec.recordingType,
          visibility: rec.visibility,
          playbackUrl,
          isSigned,
          expiresAt: isSigned ? expiresAt : null,
        };
      })
    );

    return {
      webinarId: webinar.id,
      title: webinar.title,
      recording: resolved[0],
      recordings: resolved,
    };
  },

  /**
   * Idempotently grants WebinarEntitlement records for all WEBINAR items in a paid order.
   * Must be called inside the same database transaction that marks the order PAID.
   */
  async grantEntitlementsForPaidOrder(
    tx: Prisma.TransactionClient,
    orderId: string
  ): Promise<void> {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) return;

    const webinarItems = order.items.filter((item) => item.itemType === OrderItemType.WEBINAR);
    if (webinarItems.length === 0) return;

    const latestTx = await tx.paymentTransaction.findFirst({
      where: { orderId: order.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });

    for (const item of webinarItems) {
      const webinar = await tx.webinar.findFirst({
        where: { OR: [{ id: item.catalogId }, { slug: item.catalogId }] },
        select: { id: true },
      });
      if (!webinar) {
        logger.warn({ orderId, catalogId: item.catalogId }, 'Webinar not found for paid order item');
        continue;
      }

      const existingActive = await tx.webinarEntitlement.findFirst({
        where: {
          userId: order.userId,
          webinarId: webinar.id,
          status: EntitlementStatus.ACTIVE,
        },
        select: { id: true },
      });

      if (existingActive) {
        logger.info(
          { userId: order.userId, webinarId: webinar.id, orderId },
          'Webinar entitlement already active; skipping duplicate grant'
        );
        continue;
      }

      await tx.webinarEntitlement.create({
        data: {
          userId: order.userId,
          webinarId: webinar.id,
          source: EntitlementSource.PURCHASE,
          orderId: order.id,
          paymentTransactionId: latestTx?.id ?? null,
          status: EntitlementStatus.ACTIVE,
          grantedAt: new Date(),
        },
      });

      logger.info(
        { userId: order.userId, webinarId: webinar.id, orderId },
        'Webinar entitlement granted for paid order'
      );
    }

    if (order.items.every((item) => item.itemType === OrderItemType.WEBINAR)) {
      await tx.order.update({
        where: { id: order.id },
        data: { fulfillmentStatus: FulfillmentStatus.FULFILLED },
      });
    }
  },

  /**
   * Revokes active WebinarEntitlement records linked to a refunded order.
   * Must be called inside the refund database transaction.
   */
  async revokeEntitlementsForRefundedOrder(
    tx: Prisma.TransactionClient,
    orderId: string
  ): Promise<number> {
    const result = await tx.webinarEntitlement.updateMany({
      where: {
        orderId,
        status: EntitlementStatus.ACTIVE,
      },
      data: {
        status: EntitlementStatus.REVOKED,
        revokedAt: new Date(),
      },
    });

    if (result.count > 0) {
      logger.info({ orderId, revokedCount: result.count }, 'Revoked webinar entitlements for refunded order');
    }

    return result.count;
  },
};
