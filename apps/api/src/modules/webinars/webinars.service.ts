import { Prisma } from '@prisma/client';
import { ConflictError, NotFoundError } from '../../errors/app-error';
import { deleteUploadedObject, validateUploadedRef } from '../../services/storage/storage-refs';
import { AdminActor, audit, slugify, uniqueSlug } from '../products/shop-http';
import {
  assertCanCancelWebinar,
  assertCanPublishWebinar,
  assertPricingConsistent,
  assertSalesDeadlineValid,
  assertScheduledStartInFuture,
  assertValidLifecycleTransition,
  assertValidTimezone,
  evaluateJoinAvailability,
  evaluateWebinarAccess,
  mapDiscoveryStatusToLifecycle,
} from './webinars.policy';
import { webinarEntitlementService } from './webinar-entitlement.service';
import { webinarNotificationsService } from './webinar-notifications.service';
import { webinarsRepository } from './webinars.repository';
import type {
  AddSeriesSessionInput,
  AdminListWebinarsQuery,
  CreateWebinarInput,
  CreateWebinarSeriesInput,
  ListMyWebinarsQuery,
  ListWebinarSeriesQuery,
  ListWebinarsQuery,
  UpdateWebinarInput,
} from './webinars.schemas';
import type {
  AdminWebinarDto,
  PaginatedResult,
  PublicWebinarDto,
  PublicWebinarSeriesDto,
  UserWebinarDto,
  WebinarRecordingDto,
} from './webinars.types';

type WebinarWithSeries = NonNullable<Awaited<ReturnType<typeof webinarsRepository.findPublicWebinarByIdOrSlug>>>;
type AdminWebinarRecord = NonNullable<Awaited<ReturnType<typeof webinarsRepository.findWebinarById>>>;

function buildPagination(page: number, limit: number, total: number) {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

function toPublicWebinarDto(webinar: WebinarWithSeries): PublicWebinarDto {
  return {
    id: webinar.id,
    title: webinar.title,
    slug: webinar.slug,
    shortDescription: webinar.shortDescription,
    detailedDescription: webinar.detailedDescription,
    bannerImageUrl: webinar.bannerImageUrl,
    speakerName: webinar.speakerName,
    speakerDescription: webinar.speakerDescription,
    scheduledStartAt: webinar.scheduledStartAt.toISOString(),
    durationMinutes: webinar.durationMinutes,
    timezone: webinar.timezone,
    accessType: webinar.accessType,
    pricePaise: webinar.pricePaise,
    currency: webinar.currency,
    salesDeadlineAt: webinar.salesDeadlineAt ? webinar.salesDeadlineAt.toISOString() : null,
    publicationStatus: webinar.publicationStatus,
    lifecycleStatus: webinar.lifecycleStatus,
    publishedAt: webinar.publishedAt ? webinar.publishedAt.toISOString() : null,
    series: webinar.seriesSessions
      .filter((s) => s.series.publicationStatus === 'PUBLISHED')
      .map((s) => ({
        id: s.series.id,
        title: s.series.title,
        slug: s.series.slug,
        sessionOrder: s.sessionOrder,
      })),
    createdAt: webinar.createdAt.toISOString(),
    updatedAt: webinar.updatedAt.toISOString(),
  };
}

function toAdminWebinarDto(webinar: AdminWebinarRecord, includeZoomUrl = true): AdminWebinarDto {
  return {
    ...toPublicWebinarDto(webinar),
    series: webinar.seriesSessions.map((s) => ({
      id: s.series.id,
      title: s.series.title,
      slug: s.series.slug,
      sessionOrder: s.sessionOrder,
    })),
    bannerImageKey: webinar.bannerImageKey,
    zoomMeetingUrl: includeZoomUrl ? webinar.zoomMeetingUrl : null,
    cancelledAt: webinar.cancelledAt ? webinar.cancelledAt.toISOString() : null,
    createdById: webinar.createdById,
    entitlementCount: webinar._count.entitlements,
    recordingCount: webinar._count.recordings,
  };
}

function resolveBannerFields(
  bannerImageKey: string | null | undefined,
  bannerImageUrl: string | null | undefined
): { bannerImageKey: string | null; bannerImageUrl: string | null } {
  if (bannerImageKey) {
    const validated = validateUploadedRef(
      { key: bannerImageKey, url: bannerImageUrl },
      { visibility: 'public', purposes: ['webinar'], field: 'bannerImageKey' }
    );
    return { bannerImageKey: validated.key, bannerImageUrl: validated.url };
  }
  return {
    bannerImageKey: null,
    bannerImageUrl: bannerImageUrl ?? null,
  };
}

export const webinarsService = {
  async listPublicWebinars(query: ListWebinarsQuery): Promise<PaginatedResult<PublicWebinarDto>> {
    const skip = (query.page - 1) * query.limit;
    const lifecycleStatus = mapDiscoveryStatusToLifecycle(query.status);

    const { items, total } = await webinarsRepository.findPublicWebinars({
      lifecycleStatus,
      accessType: query.accessType,
      seriesId: query.seriesId,
      search: query.search,
      skip,
      take: query.limit,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });

    return {
      items: items.map(toPublicWebinarDto),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },

  async getPublicWebinar(idOrSlug: string): Promise<PublicWebinarDto> {
    const webinar = await webinarsRepository.findPublicWebinarByIdOrSlug(idOrSlug);
    if (!webinar) {
      throw new NotFoundError('Webinar not found');
    }
    return toPublicWebinarDto(webinar);
  },

  async listPublicSeries(query: ListWebinarSeriesQuery): Promise<PaginatedResult<PublicWebinarSeriesDto>> {
    const skip = (query.page - 1) * query.limit;
    const { items, total } = await webinarsRepository.findPublicSeries({
      search: query.search,
      skip,
      take: query.limit,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });

    return {
      items: items.map((series) => ({
        id: series.id,
        title: series.title,
        slug: series.slug,
        description: series.description,
        bannerImageUrl: series.bannerImageUrl,
        publicationStatus: series.publicationStatus,
        sessionCount: series._count.sessions,
        createdAt: series.createdAt.toISOString(),
        updatedAt: series.updatedAt.toISOString(),
      })),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },

  async getPublicSeries(idOrSlug: string): Promise<PublicWebinarSeriesDto> {
    const series = await webinarsRepository.findPublicSeriesByIdOrSlug(idOrSlug);
    if (!series) {
      throw new NotFoundError('Webinar series not found');
    }

    return {
      id: series.id,
      title: series.title,
      slug: series.slug,
      description: series.description,
      bannerImageUrl: series.bannerImageUrl,
      publicationStatus: series.publicationStatus,
      sessionCount: series.sessions.length,
      sessions: series.sessions.map((session) => ({
        id: session.id,
        sessionOrder: session.sessionOrder,
        webinar: toPublicWebinarDto(session.webinar),
      })),
      createdAt: series.createdAt.toISOString(),
      updatedAt: series.updatedAt.toISOString(),
    };
  },

  async listAdminWebinars(query: AdminListWebinarsQuery): Promise<PaginatedResult<AdminWebinarDto>> {
    const skip = (query.page - 1) * query.limit;
    const { items, total } = await webinarsRepository.findAdminWebinars({
      publicationStatus: query.publicationStatus,
      lifecycleStatus: query.lifecycleStatus,
      accessType: query.accessType,
      seriesId: query.seriesId,
      search: query.search,
      skip,
      take: query.limit,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });

    return {
      items: items.map((w) => toAdminWebinarDto(w, false)),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },

  async createWebinar(input: CreateWebinarInput, actor: AdminActor): Promise<AdminWebinarDto> {
    assertValidTimezone(input.timezone);
    assertScheduledStartInFuture(input.scheduledStartAt);
    assertPricingConsistent(input.accessType, input.pricePaise);
    assertSalesDeadlineValid(input.scheduledStartAt, input.salesDeadlineAt);

    if (input.slug && (await webinarsRepository.webinarSlugExists(input.slug))) {
      throw new ConflictError(`Webinar slug '${input.slug}' is already in use`);
    }

    const slug = input.slug
      ? input.slug
      : await uniqueSlug(slugify(input.title), (candidate) => webinarsRepository.webinarSlugExists(candidate));

    const banner = resolveBannerFields(input.bannerImageKey, input.bannerImageUrl);
    const publishedAt = input.publicationStatus === 'PUBLISHED' ? new Date() : null;

    const created = await webinarsRepository.createWebinar({
      title: input.title,
      slug,
      shortDescription: input.shortDescription,
      detailedDescription: input.detailedDescription,
      bannerImageUrl: banner.bannerImageUrl,
      bannerImageKey: banner.bannerImageKey,
      speakerName: input.speakerName,
      speakerDescription: input.speakerDescription ?? null,
      scheduledStartAt: input.scheduledStartAt,
      durationMinutes: input.durationMinutes,
      timezone: input.timezone,
      zoomMeetingUrl: input.zoomMeetingUrl ?? null,
      accessType: input.accessType,
      pricePaise: input.pricePaise,
      currency: input.currency,
      salesDeadlineAt: input.salesDeadlineAt ?? null,
      publicationStatus: input.publicationStatus,
      publishedAt,
      createdBy: { connect: { id: actor.id } },
    });

    await audit(actor, 'WEBINAR_CREATE', `webinar:${created.id}`, `Created webinar '${created.title}' (${created.accessType})`);
    if (created.publicationStatus === 'PUBLISHED') {
      await webinarNotificationsService.onWebinarPublished(created);
    }
    return toAdminWebinarDto(created);
  },

  async updateWebinar(id: string, input: UpdateWebinarInput, actor: AdminActor): Promise<AdminWebinarDto> {
    const existing = await webinarsRepository.findWebinarById(id);
    if (!existing) {
      throw new NotFoundError('Webinar not found');
    }

    const nextTimezone = input.timezone ?? existing.timezone;
    const nextAccessType = input.accessType ?? existing.accessType;
    const nextPricePaise = input.pricePaise ?? existing.pricePaise;
    const nextScheduledStartAt = input.scheduledStartAt ?? existing.scheduledStartAt;
    const nextSalesDeadlineAt =
      input.salesDeadlineAt === undefined ? existing.salesDeadlineAt : input.salesDeadlineAt;

    assertValidTimezone(nextTimezone);
    if (
      input.scheduledStartAt !== undefined &&
      input.scheduledStartAt.getTime() !== existing.scheduledStartAt.getTime()
    ) {
      assertScheduledStartInFuture(input.scheduledStartAt);
    }
    assertPricingConsistent(nextAccessType, nextPricePaise);
    assertSalesDeadlineValid(nextScheduledStartAt, nextSalesDeadlineAt);

    if (input.lifecycleStatus && input.lifecycleStatus !== existing.lifecycleStatus) {
      assertValidLifecycleTransition(existing.lifecycleStatus, input.lifecycleStatus);
    }

    if (input.slug && input.slug !== existing.slug && (await webinarsRepository.webinarSlugExists(input.slug, id))) {
      throw new ConflictError(`Webinar slug '${input.slug}' is already in use`);
    }

    let bannerUpdate: { bannerImageKey?: string | null; bannerImageUrl?: string | null } = {};
    if (input.bannerImageKey !== undefined || input.bannerImageUrl !== undefined) {
      const resolved = resolveBannerFields(input.bannerImageKey, input.bannerImageUrl);
      bannerUpdate = resolved;
      if (existing.bannerImageKey && existing.bannerImageKey !== resolved.bannerImageKey) {
        await deleteUploadedObject(existing.bannerImageKey);
      }
    }

    const cancelledAtUpdate =
      input.lifecycleStatus === 'CANCELLED' && existing.lifecycleStatus !== 'CANCELLED'
        ? { cancelledAt: new Date() }
        : {};

    const updated = await webinarsRepository.updateWebinar(id, {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
      ...(input.shortDescription !== undefined ? { shortDescription: input.shortDescription } : {}),
      ...(input.detailedDescription !== undefined ? { detailedDescription: input.detailedDescription } : {}),
      ...(input.speakerName !== undefined ? { speakerName: input.speakerName } : {}),
      ...(input.speakerDescription !== undefined ? { speakerDescription: input.speakerDescription } : {}),
      ...(input.scheduledStartAt !== undefined ? { scheduledStartAt: input.scheduledStartAt } : {}),
      ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
      ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
      ...(input.zoomMeetingUrl !== undefined ? { zoomMeetingUrl: input.zoomMeetingUrl } : {}),
      ...(input.accessType !== undefined ? { accessType: input.accessType } : {}),
      ...(input.pricePaise !== undefined ? { pricePaise: input.pricePaise } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.salesDeadlineAt !== undefined ? { salesDeadlineAt: input.salesDeadlineAt } : {}),
      ...(input.lifecycleStatus !== undefined ? { lifecycleStatus: input.lifecycleStatus } : {}),
      ...bannerUpdate,
      ...cancelledAtUpdate,
    });

    await audit(actor, 'WEBINAR_UPDATE', `webinar:${id}`, `Updated webinar '${updated.title}'`);
    if (input.lifecycleStatus === 'CANCELLED' && existing.lifecycleStatus !== 'CANCELLED') {
      await webinarNotificationsService.onWebinarCancelled(updated);
    } else if (
      input.scheduledStartAt &&
      input.scheduledStartAt.getTime() !== existing.scheduledStartAt.getTime()
    ) {
      await webinarNotificationsService.onWebinarRescheduled(updated);
    }
    return toAdminWebinarDto(updated);
  },

  async deleteWebinar(id: string, actor: AdminActor): Promise<{ deleted: boolean; archived: boolean }> {
    const existing = await webinarsRepository.findWebinarById(id);
    if (!existing) {
      throw new NotFoundError('Webinar not found');
    }

    const entitlementCount = await webinarsRepository.countWebinarEntitlements(id);
    if (entitlementCount > 0) {
      await webinarsRepository.updateWebinar(id, { publicationStatus: 'ARCHIVED' });
      await audit(
        actor,
        'WEBINAR_ARCHIVE',
        `webinar:${id}`,
        `Archived webinar '${existing.title}' (has ${entitlementCount} entitlement records)`
      );
      return { deleted: false, archived: true };
    }

    if (existing.bannerImageKey) {
      await deleteUploadedObject(existing.bannerImageKey);
    }

    await webinarsRepository.deleteWebinar(id);
    await audit(actor, 'WEBINAR_DELETE', `webinar:${id}`, `Deleted webinar '${existing.title}'`);
    return { deleted: true, archived: false };
  },

  async publishWebinar(id: string, actor: AdminActor): Promise<AdminWebinarDto> {
    const existing = await webinarsRepository.findWebinarById(id);
    if (!existing) {
      throw new NotFoundError('Webinar not found');
    }

    assertCanPublishWebinar(existing);

    const updated = await webinarsRepository.updateWebinar(id, {
      publicationStatus: 'PUBLISHED',
      publishedAt: existing.publishedAt ?? new Date(),
    });

    await audit(actor, 'WEBINAR_PUBLISH', `webinar:${id}`, `Published webinar '${updated.title}'`);
    await webinarNotificationsService.onWebinarPublished(updated);
    return toAdminWebinarDto(updated);
  },

  async cancelWebinar(id: string, actor: AdminActor): Promise<AdminWebinarDto> {
    const existing = await webinarsRepository.findWebinarById(id);
    if (!existing) {
      throw new NotFoundError('Webinar not found');
    }

    assertCanCancelWebinar(existing);

    const updated = await webinarsRepository.updateWebinar(id, {
      lifecycleStatus: 'CANCELLED',
      cancelledAt: new Date(),
    });

    await audit(actor, 'WEBINAR_CANCEL', `webinar:${id}`, `Cancelled webinar '${updated.title}'`);
    await webinarNotificationsService.onWebinarCancelled(updated);
    return toAdminWebinarDto(updated);
  },

  async createSeries(input: CreateWebinarSeriesInput, actor: AdminActor): Promise<PublicWebinarSeriesDto> {
    if (input.slug && (await webinarsRepository.seriesSlugExists(input.slug))) {
      throw new ConflictError(`Webinar series slug '${input.slug}' is already in use`);
    }

    const slug = input.slug
      ? input.slug
      : await uniqueSlug(slugify(input.title), (candidate) => webinarsRepository.seriesSlugExists(candidate));

    const banner = resolveBannerFields(input.bannerImageKey, input.bannerImageUrl);

    const created = await webinarsRepository.createSeries({
      title: input.title,
      slug,
      description: input.description,
      bannerImageUrl: banner.bannerImageUrl,
      bannerImageKey: banner.bannerImageKey,
      publicationStatus: input.publicationStatus,
      createdBy: { connect: { id: actor.id } },
    });

    await audit(actor, 'WEBINAR_SERIES_CREATE', `webinar_series:${created.id}`, `Created webinar series '${created.title}'`);
    return {
      id: created.id,
      title: created.title,
      slug: created.slug,
      description: created.description,
      bannerImageUrl: created.bannerImageUrl,
      publicationStatus: created.publicationStatus,
      sessionCount: created._count.sessions,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  },

  async addSeriesSession(seriesId: string, input: AddSeriesSessionInput, actor: AdminActor) {
    const [series, webinar] = await Promise.all([
      webinarsRepository.findSeriesById(seriesId),
      webinarsRepository.findWebinarById(input.webinarId),
    ]);

    if (!series) throw new NotFoundError('Webinar series not found');
    if (!webinar) throw new NotFoundError('Webinar not found');

    try {
      const session = await webinarsRepository.addSeriesSession(seriesId, input.webinarId, input.sessionOrder);
      await audit(
        actor,
        'WEBINAR_SERIES_ADD_SESSION',
        `webinar_series:${seriesId}`,
        `Added webinar '${webinar.title}' as session ${input.sessionOrder}`
      );
      return {
        id: session.id,
        seriesId: session.seriesId,
        webinarId: session.webinarId,
        sessionOrder: session.sessionOrder,
        webinar: toPublicWebinarDto(session.webinar),
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('Webinar or sessionOrder is already assigned in this series');
      }
      throw err;
    }
  },

  async listUserWebinars(userId: string, query: ListMyWebinarsQuery): Promise<PaginatedResult<UserWebinarDto>> {
    const skip = (query.page - 1) * query.limit;
    const lifecycleStatus = mapDiscoveryStatusToLifecycle(query.status);

    const { items, total } = await webinarsRepository.findUserAccessibleWebinars({
      userId,
      lifecycleStatus,
      skip,
      take: query.limit,
    });

    return {
      items: items.map((webinar) => {
        const entitlement = webinar.entitlements[0] ?? null;
        const access = evaluateWebinarAccess(webinar, userId, entitlement);
        const recordings: WebinarRecordingDto[] = webinar.recordings
          .filter((rec) => rec.visibility === 'PUBLIC' || (access.hasAccess && rec.visibility === 'ENTITLED_ONLY'))
          .map((rec) => ({
            id: rec.id,
            title: rec.title,
            recordingUrl: rec.storageKey ? null : rec.recordingUrl,
            recordingType: rec.recordingType,
            visibility: rec.visibility,
            createdAt: rec.createdAt.toISOString(),
          }));

        return {
          ...toPublicWebinarDto(webinar),
          access,
          joinAvailability: evaluateJoinAvailability(webinar),
          zoomMeetingUrl: access.hasAccess ? webinar.zoomMeetingUrl : null,
          recordings,
        };
      }),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },

  async getUserWebinarDetail(idOrSlug: string, userId: string): Promise<UserWebinarDto> {
    const webinar = await webinarsRepository.findUserWebinarDetail(idOrSlug, userId);
    if (!webinar) {
      throw new NotFoundError('Webinar not found');
    }

    const authz = await webinarEntitlementService.canUserAccessWebinar(userId, webinar.id);
    const access = authz.decision;

    const recordings: WebinarRecordingDto[] = webinar.recordings
      .filter((rec) => rec.visibility === 'PUBLIC' || (access.hasAccess && rec.visibility === 'ENTITLED_ONLY'))
      .map((rec) => ({
        id: rec.id,
        title: rec.title,
        recordingUrl: rec.storageKey ? null : rec.recordingUrl,
        recordingType: rec.recordingType,
        visibility: rec.visibility,
        createdAt: rec.createdAt.toISOString(),
      }));

    return {
      ...toPublicWebinarDto(webinar),
      access,
      joinAvailability: evaluateJoinAvailability(webinar),
      zoomMeetingUrl: access.hasAccess ? webinar.zoomMeetingUrl : null,
      recordings,
    };
  },
};
