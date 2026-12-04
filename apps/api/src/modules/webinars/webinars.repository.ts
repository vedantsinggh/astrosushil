import { Prisma, WebinarAccessType, WebinarLifecycleStatus, WebinarPublicationStatus } from '@prisma/client';
import { prisma } from '../../services/prisma.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const seriesIncludeForWebinar = {
  seriesSessions: {
    orderBy: { sessionOrder: 'asc' as const },
    include: {
      series: {
        select: {
          id: true,
          title: true,
          slug: true,
          publicationStatus: true,
        },
      },
    },
  },
};

export interface FindPublicWebinarsParams {
  lifecycleStatus?: WebinarLifecycleStatus;
  accessType?: WebinarAccessType;
  seriesId?: string;
  search?: string;
  skip: number;
  take: number;
  sortBy: 'scheduledStartAt' | 'createdAt' | 'pricePaise' | 'title';
  sortOrder: 'asc' | 'desc';
}

export interface FindAdminWebinarsParams {
  publicationStatus?: WebinarPublicationStatus;
  lifecycleStatus?: WebinarLifecycleStatus;
  accessType?: WebinarAccessType;
  seriesId?: string;
  search?: string;
  skip: number;
  take: number;
  sortBy: 'scheduledStartAt' | 'createdAt' | 'pricePaise' | 'title';
  sortOrder: 'asc' | 'desc';
}

export interface FindPublicSeriesParams {
  search?: string;
  skip: number;
  take: number;
  sortBy: 'createdAt' | 'title';
  sortOrder: 'asc' | 'desc';
}

function buildSearchWhere(search?: string): Prisma.WebinarWhereInput | undefined {
  if (!search) return undefined;
  return {
    OR: [
      { title: { contains: search, mode: 'insensitive' } },
      { shortDescription: { contains: search, mode: 'insensitive' } },
      { speakerName: { contains: search, mode: 'insensitive' } },
    ],
  };
}

export const webinarsRepository = {
  async findPublicWebinars(params: FindPublicWebinarsParams) {
    const where: Prisma.WebinarWhereInput = {
      publicationStatus: 'PUBLISHED',
      ...(params.lifecycleStatus ? { lifecycleStatus: params.lifecycleStatus } : {}),
      ...(params.accessType ? { accessType: params.accessType } : {}),
      ...(params.seriesId
        ? {
            seriesSessions: {
              some: {
                seriesId: params.seriesId,
                series: { publicationStatus: 'PUBLISHED' },
              },
            },
          }
        : {}),
      ...(buildSearchWhere(params.search) ?? {}),
    };

    const [items, total] = await Promise.all([
      prisma.webinar.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: { [params.sortBy]: params.sortOrder },
        include: seriesIncludeForWebinar,
      }),
      prisma.webinar.count({ where }),
    ]);

    return { items, total };
  },

  async findPublicWebinarByIdOrSlug(idOrSlug: string) {
    const where: Prisma.WebinarWhereInput = UUID_REGEX.test(idOrSlug)
      ? { id: idOrSlug, publicationStatus: 'PUBLISHED' }
      : { slug: idOrSlug, publicationStatus: 'PUBLISHED' };

    return prisma.webinar.findFirst({
      where,
      include: seriesIncludeForWebinar,
    });
  },

  async findAdminWebinars(params: FindAdminWebinarsParams) {
    const where: Prisma.WebinarWhereInput = {
      ...(params.publicationStatus ? { publicationStatus: params.publicationStatus } : {}),
      ...(params.lifecycleStatus ? { lifecycleStatus: params.lifecycleStatus } : {}),
      ...(params.accessType ? { accessType: params.accessType } : {}),
      ...(params.seriesId ? { seriesSessions: { some: { seriesId: params.seriesId } } } : {}),
      ...(buildSearchWhere(params.search) ?? {}),
    };

    const [items, total] = await Promise.all([
      prisma.webinar.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: { [params.sortBy]: params.sortOrder },
        include: {
          ...seriesIncludeForWebinar,
          _count: {
            select: {
              entitlements: { where: { status: 'ACTIVE' } },
              recordings: true,
            },
          },
        },
      }),
      prisma.webinar.count({ where }),
    ]);

    return { items, total };
  },

  async findWebinarById(id: string) {
    return prisma.webinar.findUnique({
      where: { id },
      include: {
        ...seriesIncludeForWebinar,
        _count: {
          select: {
            entitlements: { where: { status: 'ACTIVE' } },
            recordings: true,
          },
        },
      },
    });
  },

  async webinarSlugExists(slug: string, excludeId?: string): Promise<boolean> {
    const found = await prisma.webinar.findFirst({
      where: {
        slug,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    return Boolean(found);
  },

  async createWebinar(data: Prisma.WebinarCreateInput) {
    return prisma.webinar.create({
      data,
      include: {
        ...seriesIncludeForWebinar,
        _count: {
          select: {
            entitlements: { where: { status: 'ACTIVE' } },
            recordings: true,
          },
        },
      },
    });
  },

  async updateWebinar(id: string, data: Prisma.WebinarUpdateInput) {
    return prisma.webinar.update({
      where: { id },
      data,
      include: {
        ...seriesIncludeForWebinar,
        _count: {
          select: {
            entitlements: { where: { status: 'ACTIVE' } },
            recordings: true,
          },
        },
      },
    });
  },

  async countWebinarEntitlements(webinarId: string): Promise<number> {
    return prisma.webinarEntitlement.count({ where: { webinarId } });
  },

  async deleteWebinar(id: string) {
    return prisma.webinar.delete({ where: { id } });
  },

  async findPublicSeries(params: FindPublicSeriesParams) {
    const where: Prisma.WebinarSeriesWhereInput = {
      publicationStatus: 'PUBLISHED',
      ...(params.search
        ? {
            OR: [
              { title: { contains: params.search, mode: 'insensitive' } },
              { description: { contains: params.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.webinarSeries.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: { [params.sortBy]: params.sortOrder },
        include: {
          _count: {
            select: {
              sessions: {
                where: { webinar: { publicationStatus: 'PUBLISHED' } },
              },
            },
          },
        },
      }),
      prisma.webinarSeries.count({ where }),
    ]);

    return { items, total };
  },

  async findPublicSeriesByIdOrSlug(idOrSlug: string) {
    const where: Prisma.WebinarSeriesWhereInput = UUID_REGEX.test(idOrSlug)
      ? { id: idOrSlug, publicationStatus: 'PUBLISHED' }
      : { slug: idOrSlug, publicationStatus: 'PUBLISHED' };

    return prisma.webinarSeries.findFirst({
      where,
      include: {
        sessions: {
          where: { webinar: { publicationStatus: 'PUBLISHED' } },
          orderBy: { sessionOrder: 'asc' },
          include: {
            webinar: {
              include: seriesIncludeForWebinar,
            },
          },
        },
      },
    });
  },

  async findSeriesById(id: string) {
    return prisma.webinarSeries.findUnique({
      where: { id },
      include: {
        sessions: {
          orderBy: { sessionOrder: 'asc' },
          include: {
            webinar: {
              include: seriesIncludeForWebinar,
            },
          },
        },
      },
    });
  },

  async seriesSlugExists(slug: string, excludeId?: string): Promise<boolean> {
    const found = await prisma.webinarSeries.findFirst({
      where: {
        slug,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    return Boolean(found);
  },

  async createSeries(data: Prisma.WebinarSeriesCreateInput) {
    return prisma.webinarSeries.create({
      data,
      include: {
        _count: { select: { sessions: true } },
      },
    });
  },

  async addSeriesSession(seriesId: string, webinarId: string, sessionOrder: number) {
    return prisma.webinarSeriesSession.create({
      data: {
        seriesId,
        webinarId,
        sessionOrder,
      },
      include: {
        webinar: {
          include: seriesIncludeForWebinar,
        },
      },
    });
  },

  async findUserAccessibleWebinars(params: {
    userId: string;
    lifecycleStatus?: WebinarLifecycleStatus;
    skip: number;
    take: number;
  }) {
    const where: Prisma.WebinarWhereInput = {
      publicationStatus: 'PUBLISHED',
      ...(params.lifecycleStatus ? { lifecycleStatus: params.lifecycleStatus } : {}),
      OR: [
        { accessType: 'FREE' },
        {
          accessType: 'PAID',
          entitlements: {
            some: {
              userId: params.userId,
              status: 'ACTIVE',
            },
          },
        },
      ],
    };

    const [items, total] = await Promise.all([
      prisma.webinar.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: { scheduledStartAt: 'asc' },
        include: {
          ...seriesIncludeForWebinar,
          entitlements: {
            where: { userId: params.userId },
            orderBy: { grantedAt: 'desc' },
            take: 1,
          },
          recordings: {
            where: {
              visibility: { in: ['PUBLIC', 'ENTITLED_ONLY'] },
            },
            orderBy: { createdAt: 'asc' },
          },
        },
      }),
      prisma.webinar.count({ where }),
    ]);

    return { items, total };
  },

  async findUserWebinarDetail(idOrSlug: string, userId: string) {
    const where: Prisma.WebinarWhereInput = UUID_REGEX.test(idOrSlug)
      ? { id: idOrSlug, publicationStatus: 'PUBLISHED' }
      : { slug: idOrSlug, publicationStatus: 'PUBLISHED' };

    return prisma.webinar.findFirst({
      where,
      include: {
        ...seriesIncludeForWebinar,
        entitlements: {
          where: { userId },
          orderBy: { grantedAt: 'desc' },
          take: 1,
        },
        recordings: {
          where: {
            visibility: { in: ['PUBLIC', 'ENTITLED_ONLY'] },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  },
};
