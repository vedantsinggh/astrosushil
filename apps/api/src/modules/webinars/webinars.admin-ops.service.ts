import { OrderItemType, OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { ConflictError, NotFoundError, ValidationError } from '../../errors/app-error';
import { prisma } from '../../services/prisma.service';
import { deleteUploadedObject, validateUploadedRef } from '../../services/storage/storage-refs';
import { parseDateBound } from '../../utils/business-time';
import { AdminActor, audit, slugify, uniqueSlug } from '../products/shop-http';
import { webinarsRepository } from './webinars.repository';
import { webinarNotificationsService } from './webinar-notifications.service';
import type {
  AdminListPurchasesQuerySchema,
  AdminListRecordingsQuerySchema,
  CreateWebinarRecordingSchema,
  ListWebinarSeriesQuery,
  UpdateWebinarRecordingSchema,
  UpdateWebinarSeriesSchema,
} from './webinars.schemas';
import { z } from 'zod/v3';

type AdminListPurchasesQuery = z.infer<typeof AdminListPurchasesQuerySchema>;
type AdminListRecordingsQuery = z.infer<typeof AdminListRecordingsQuerySchema>;
type CreateWebinarRecordingInput = z.infer<typeof CreateWebinarRecordingSchema>;
type UpdateWebinarRecordingInput = z.infer<typeof UpdateWebinarRecordingSchema>;
type UpdateWebinarSeriesInput = z.infer<typeof UpdateWebinarSeriesSchema>;

function buildPagination(page: number, limit: number, total: number) {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

function resolveSeriesBanner(
  bannerImageKey: string | null | undefined,
  bannerImageUrl: string | null | undefined
): { bannerImageKey: string | null; bannerImageUrl: string | null } {
  if (bannerImageKey) {
    const validated = validateUploadedRef(
      { key: bannerImageKey, url: bannerImageUrl },
      { visibility: 'public', purposes: ['webinar', 'banner'], field: 'bannerImageKey' }
    );
    return { bannerImageKey: validated.key, bannerImageUrl: validated.url };
  }
  return { bannerImageKey: null, bannerImageUrl: bannerImageUrl ?? null };
}

export const webinarsAdminOpsService = {
  async getDashboardStats() {
    const [
      totalWebinars,
      publishedWebinars,
      upcomingWebinars,
      liveWebinars,
      completedWebinars,
      cancelledWebinars,
      availableRecordings,
      paidAggregate,
    ] = await Promise.all([
      prisma.webinar.count(),
      prisma.webinar.count({ where: { publicationStatus: 'PUBLISHED' } }),
      prisma.webinar.count({ where: { lifecycleStatus: 'SCHEDULED' } }),
      prisma.webinar.count({ where: { lifecycleStatus: 'LIVE' } }),
      prisma.webinar.count({ where: { lifecycleStatus: 'COMPLETED' } }),
      prisma.webinar.count({ where: { lifecycleStatus: 'CANCELLED' } }),
      prisma.webinarRecording.count(),
      prisma.orderItem.aggregate({
        where: {
          itemType: OrderItemType.WEBINAR,
          order: {
            status: OrderStatus.PAID,
            paymentStatus: PaymentStatus.CAPTURED,
          },
        },
        _count: { id: true },
        _sum: { totalAmount: true },
      }),
    ]);

    return {
      totalWebinars,
      publishedWebinars,
      upcomingWebinars,
      liveWebinars,
      completedWebinars,
      cancelledWebinars,
      totalPaidPurchases: paidAggregate._count.id,
      totalRevenuePaise: paidAggregate._sum.totalAmount ?? 0,
      availableRecordings,
    };
  },

  async getAnalytics() {
    const [paidItems, webinars, completedWithRecCount, completedTotal] = await Promise.all([
      prisma.orderItem.findMany({
        where: {
          itemType: OrderItemType.WEBINAR,
          order: {
            status: OrderStatus.PAID,
            paymentStatus: PaymentStatus.CAPTURED,
          },
        },
        select: {
          catalogId: true,
          title: true,
          totalAmount: true,
          order: {
            select: {
              paidAt: true,
              createdAt: true,
            },
          },
        },
      }),
      prisma.webinar.findMany({
        select: {
          id: true,
          title: true,
          accessType: true,
          lifecycleStatus: true,
        },
      }),
      prisma.webinar.count({
        where: {
          lifecycleStatus: 'COMPLETED',
          recordings: { some: {} },
        },
      }),
      prisma.webinar.count({
        where: { lifecycleStatus: 'COMPLETED' },
      }),
    ]);

    const byWebinar = new Map<string, { webinarId: string; title: string; purchases: number; revenuePaise: number }>();
    const byDate = new Map<string, { date: string; purchases: number; revenuePaise: number }>();
    const webinarMap = new Map(webinars.map((w) => [w.id, w]));

    let totalRevenuePaise = 0;
    for (const item of paidItems) {
      totalRevenuePaise += item.totalAmount;
      const w = webinarMap.get(item.catalogId);
      const wTitle = w?.title || item.title;
      const wEntry = byWebinar.get(item.catalogId) ?? {
        webinarId: item.catalogId,
        title: wTitle,
        purchases: 0,
        revenuePaise: 0,
      };
      wEntry.purchases += 1;
      wEntry.revenuePaise += item.totalAmount;
      byWebinar.set(item.catalogId, wEntry);

      const dt = (item.order.paidAt ?? item.order.createdAt).toISOString().slice(0, 10);
      const dEntry = byDate.get(dt) ?? { date: dt, purchases: 0, revenuePaise: 0 };
      dEntry.purchases += 1;
      dEntry.revenuePaise += item.totalAmount;
      byDate.set(dt, dEntry);
    }

    const freeCount = webinars.filter((w) => w.accessType === 'FREE').length;
    const paidCount = webinars.filter((w) => w.accessType === 'PAID').length;

    return {
      summary: {
        totalPurchases: paidItems.length,
        totalRevenuePaise,
        freeCount,
        paidCount,
        completedWithRecordings: completedWithRecCount,
        completedTotal,
      },
      revenueByWebinar: [...byWebinar.values()].sort((a, b) => b.revenuePaise - a.revenuePaise),
      revenueOverTime: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
  },

  async getAdminWebinar(id: string) {
    const webinar = await webinarsRepository.findWebinarById(id);
    if (!webinar) throw new NotFoundError('Webinar not found');
    return {
      id: webinar.id,
      title: webinar.title,
      slug: webinar.slug,
      shortDescription: webinar.shortDescription,
      detailedDescription: webinar.detailedDescription,
      bannerImageUrl: webinar.bannerImageUrl,
      bannerImageKey: webinar.bannerImageKey,
      speakerName: webinar.speakerName,
      speakerDescription: webinar.speakerDescription,
      scheduledStartAt: webinar.scheduledStartAt.toISOString(),
      durationMinutes: webinar.durationMinutes,
      timezone: webinar.timezone,
      zoomMeetingUrl: webinar.zoomMeetingUrl,
      accessType: webinar.accessType,
      pricePaise: webinar.pricePaise,
      currency: webinar.currency,
      salesDeadlineAt: webinar.salesDeadlineAt ? webinar.salesDeadlineAt.toISOString() : null,
      publicationStatus: webinar.publicationStatus,
      lifecycleStatus: webinar.lifecycleStatus,
      publishedAt: webinar.publishedAt ? webinar.publishedAt.toISOString() : null,
      cancelledAt: webinar.cancelledAt ? webinar.cancelledAt.toISOString() : null,
      createdById: webinar.createdById,
      entitlementCount: webinar._count.entitlements,
      recordingCount: webinar._count.recordings,
      series: webinar.seriesSessions.map((s) => ({
        id: s.series.id,
        title: s.series.title,
        slug: s.series.slug,
        sessionOrder: s.sessionOrder,
      })),
      createdAt: webinar.createdAt.toISOString(),
      updatedAt: webinar.updatedAt.toISOString(),
    };
  },

  async unpublishWebinar(id: string, actor: AdminActor) {
    const existing = await webinarsRepository.findWebinarById(id);
    if (!existing) throw new NotFoundError('Webinar not found');
    if (existing.publicationStatus === 'ARCHIVED') {
      throw new ConflictError('Archived webinars cannot be unpublished');
    }
    const updated = await webinarsRepository.updateWebinar(id, { publicationStatus: 'DRAFT' });
    await audit(actor, 'WEBINAR_UNPUBLISH', `webinar:${id}`, `Unpublished webinar '${updated.title}'`);
    return this.getAdminWebinar(updated.id);
  },

  async listAdminSeries(query: ListWebinarSeriesQuery) {
    const skip = (query.page - 1) * query.limit;
    const where: Prisma.WebinarSeriesWhereInput = query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: 'insensitive' } },
            { description: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {};

    const [items, total] = await Promise.all([
      prisma.webinarSeries.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { [query.sortBy]: query.sortOrder },
        include: {
          sessions: {
            orderBy: { sessionOrder: 'asc' },
            include: {
              webinar: {
                select: {
                  id: true,
                  title: true,
                  slug: true,
                  scheduledStartAt: true,
                  publicationStatus: true,
                  lifecycleStatus: true,
                  accessType: true,
                  pricePaise: true,
                },
              },
            },
          },
        },
      }),
      prisma.webinarSeries.count({ where }),
    ]);

    return {
      items: items.map((s) => ({
        id: s.id,
        title: s.title,
        slug: s.slug,
        description: s.description,
        bannerImageUrl: s.bannerImageUrl,
        bannerImageKey: s.bannerImageKey,
        publicationStatus: s.publicationStatus,
        sessionCount: s.sessions.length,
        sessions: s.sessions.map((sess) => ({
          id: sess.id,
          sessionOrder: sess.sessionOrder,
          webinarId: sess.webinarId,
          webinar: {
            ...sess.webinar,
            scheduledStartAt: sess.webinar.scheduledStartAt.toISOString(),
          },
        })),
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      })),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },

  async updateSeries(id: string, input: UpdateWebinarSeriesInput, actor: AdminActor) {
    const existing = await prisma.webinarSeries.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Webinar series not found');

    if (input.slug && input.slug !== existing.slug && (await webinarsRepository.seriesSlugExists(input.slug, id))) {
      throw new ConflictError(`Webinar series slug '${input.slug}' is already in use`);
    }

    let bannerUpdate: { bannerImageKey?: string | null; bannerImageUrl?: string | null } = {};
    if (input.bannerImageKey !== undefined || input.bannerImageUrl !== undefined) {
      bannerUpdate = resolveSeriesBanner(input.bannerImageKey, input.bannerImageUrl);
      if (existing.bannerImageKey && existing.bannerImageKey !== bannerUpdate.bannerImageKey) {
        await deleteUploadedObject(existing.bannerImageKey);
      }
    }

    const updated = await prisma.webinarSeries.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.slug !== undefined
          ? { slug: input.slug }
          : input.title !== undefined && input.title !== existing.title
            ? { slug: await uniqueSlug(slugify(input.title), (c) => webinarsRepository.seriesSlugExists(c, id)) }
            : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...bannerUpdate,
      },
    });

    await audit(actor, 'WEBINAR_SERIES_UPDATE', `webinar_series:${id}`, `Updated series '${updated.title}'`);
    return updated;
  },

  async publishSeries(id: string, actor: AdminActor) {
    const existing = await prisma.webinarSeries.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Webinar series not found');
    const updated = await prisma.webinarSeries.update({
      where: { id },
      data: { publicationStatus: 'PUBLISHED' },
    });
    await audit(actor, 'WEBINAR_SERIES_PUBLISH', `webinar_series:${id}`, `Published series '${updated.title}'`);
    return updated;
  },

  async unpublishSeries(id: string, actor: AdminActor) {
    const existing = await prisma.webinarSeries.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Webinar series not found');
    const updated = await prisma.webinarSeries.update({
      where: { id },
      data: { publicationStatus: 'DRAFT' },
    });
    await audit(actor, 'WEBINAR_SERIES_UNPUBLISH', `webinar_series:${id}`, `Unpublished series '${updated.title}'`);
    return updated;
  },

  async deleteSeries(id: string, actor: AdminActor) {
    const existing = await prisma.webinarSeries.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Webinar series not found');
    if (existing.bannerImageKey) await deleteUploadedObject(existing.bannerImageKey);
    await prisma.webinarSeries.delete({ where: { id } });
    await audit(actor, 'WEBINAR_SERIES_DELETE', `webinar_series:${id}`, `Deleted series '${existing.title}'`);
    return { deleted: true };
  },

  async removeSeriesSession(seriesId: string, sessionId: string, actor: AdminActor) {
    const session = await prisma.webinarSeriesSession.findFirst({
      where: { id: sessionId, seriesId },
    });
    if (!session) throw new NotFoundError('Series session not found');
    await prisma.webinarSeriesSession.delete({ where: { id: sessionId } });
    await audit(actor, 'WEBINAR_SERIES_REMOVE_SESSION', `webinar_series:${seriesId}`, `Removed session ${sessionId}`);
    return { deleted: true };
  },

  async reorderSeriesSessions(seriesId: string, sessionIds: string[], actor: AdminActor) {
    const sessions = await prisma.webinarSeriesSession.findMany({
      where: { seriesId },
      orderBy: { sessionOrder: 'asc' },
    });
    if (sessions.length === 0) throw new NotFoundError('No sessions found for this series');

    const existingIds = new Set(sessions.map((s) => s.id));
    if (sessionIds.length !== sessions.length || sessionIds.some((id) => !existingIds.has(id))) {
      throw new ValidationError('sessionIds must contain every session of the series exactly once');
    }

    await prisma.$transaction(async (tx) => {
      // Shift to temporary negative/high orders first to satisfy unique (seriesId, sessionOrder)
      for (let i = 0; i < sessionIds.length; i++) {
        await tx.webinarSeriesSession.update({
          where: { id: sessionIds[i] },
          data: { sessionOrder: 10000 + i },
        });
      }
      for (let i = 0; i < sessionIds.length; i++) {
        await tx.webinarSeriesSession.update({
          where: { id: sessionIds[i] },
          data: { sessionOrder: i + 1 },
        });
      }
    });

    await audit(actor, 'WEBINAR_SERIES_REORDER', `webinar_series:${seriesId}`, `Reordered ${sessionIds.length} sessions`);
    return { reordered: true };
  },

  async listPurchases(query: AdminListPurchasesQuery) {
    const skip = (query.page - 1) * query.limit;
    const fromDate = query.from ? parseDateBound(query.from, 'start') : undefined;
    const toDate = query.to ? parseDateBound(query.to, 'end') : undefined;

    const orderWhere: Prisma.OrderWhereInput = {
      ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
      ...(fromDate || toDate
        ? {
            createdAt: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
        : {}),
      ...(query.entitlementStatus
        ? {
            webinarEntitlements: {
              some: { status: query.entitlementStatus },
            },
          }
        : {}),
    };

    const where: Prisma.OrderItemWhereInput = {
      itemType: OrderItemType.WEBINAR,
      ...(query.webinarId ? { catalogId: query.webinarId } : {}),
      order: orderWhere,
    };

    const [items, total] = await Promise.all([
      prisma.orderItem.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          order: {
            select: {
              id: true,
              razorpayOrderId: true,
              razorpayPaymentId: true,
              amount: true,
              currency: true,
              status: true,
              paymentStatus: true,
              paidAt: true,
              createdAt: true,
              user: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  phoneNumber: true,
                },
              },
              webinarEntitlements: {
                select: {
                  id: true,
                  webinarId: true,
                  status: true,
                  source: true,
                  grantedAt: true,
                  revokedAt: true,
                },
              },
            },
          },
        },
      }),
      prisma.orderItem.count({ where }),
    ]);

    return {
      items: items.map((item) => {
        const entitlement = item.order.webinarEntitlements.find((e) => e.webinarId === item.catalogId) ?? null;
        return {
          orderId: item.order.id,
          webinarId: item.catalogId,
          webinarTitle: item.title,
          user: item.order.user,
          paymentReference: item.order.razorpayPaymentId || item.order.razorpayOrderId,
          amountPaise: item.totalAmount,
          currency: item.currency,
          orderStatus: item.order.status,
          paymentStatus: item.order.paymentStatus,
          entitlementStatus: entitlement?.status ?? null,
          entitlementSource: entitlement?.source ?? null,
          purchasedAt: (item.order.paidAt ?? item.order.createdAt).toISOString(),
        };
      }),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },

  async listRecordings(query: AdminListRecordingsQuery) {
    const skip = (query.page - 1) * query.limit;
    const where: Prisma.WebinarRecordingWhereInput = {
      ...(query.webinarId ? { webinarId: query.webinarId } : {}),
      ...(query.visibility ? { visibility: query.visibility } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.webinarRecording.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          webinar: {
            select: {
              id: true,
              title: true,
              slug: true,
              lifecycleStatus: true,
            },
          },
        },
      }),
      prisma.webinarRecording.count({ where }),
    ]);

    return {
      items: items.map((rec) => ({
        id: rec.id,
        webinarId: rec.webinarId,
        webinarTitle: rec.webinar.title,
        webinarLifecycleStatus: rec.webinar.lifecycleStatus,
        title: rec.title,
        recordingUrl: rec.recordingUrl,
        storageKey: rec.storageKey,
        recordingType: rec.recordingType,
        visibility: rec.visibility,
        createdAt: rec.createdAt.toISOString(),
        updatedAt: rec.updatedAt.toISOString(),
      })),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },

  async createRecording(webinarId: string, input: CreateWebinarRecordingInput, actor: AdminActor) {
    const webinar = await webinarsRepository.findWebinarById(webinarId);
    if (!webinar) throw new NotFoundError('Webinar not found');

    const created = await prisma.webinarRecording.create({
      data: {
        webinarId,
        title: input.title,
        recordingUrl: input.recordingUrl ?? null,
        storageKey: input.storageKey ?? null,
        recordingType: input.recordingType,
        visibility: input.visibility,
      },
    });

    await audit(actor, 'WEBINAR_RECORDING_CREATE', `webinar_recording:${created.id}`, `Added recording '${created.title}' to webinar ${webinarId}`);
    await webinarNotificationsService.onRecordingAvailable(webinarId, created.id, created.visibility);
    return created;
  },

  async updateRecording(recordingId: string, input: UpdateWebinarRecordingInput, actor: AdminActor) {
    const existing = await prisma.webinarRecording.findUnique({ where: { id: recordingId } });
    if (!existing) throw new NotFoundError('Webinar recording not found');

    const updated = await prisma.webinarRecording.update({
      where: { id: recordingId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.recordingUrl !== undefined ? { recordingUrl: input.recordingUrl } : {}),
        ...(input.storageKey !== undefined ? { storageKey: input.storageKey } : {}),
        ...(input.recordingType !== undefined ? { recordingType: input.recordingType } : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
      },
    });

    await audit(actor, 'WEBINAR_RECORDING_UPDATE', `webinar_recording:${recordingId}`, `Updated recording '${updated.title}'`);
    return updated;
  },

  async deleteRecording(recordingId: string, actor: AdminActor) {
    const existing = await prisma.webinarRecording.findUnique({ where: { id: recordingId } });
    if (!existing) throw new NotFoundError('Webinar recording not found');
    await prisma.webinarRecording.delete({ where: { id: recordingId } });
    await audit(actor, 'WEBINAR_RECORDING_DELETE', `webinar_recording:${recordingId}`, `Deleted recording '${existing.title}'`);
    return { deleted: true };
  },
};
