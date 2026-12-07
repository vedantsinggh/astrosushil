import { z } from 'zod/v3';
import {
  WebinarAccessType,
  WebinarLifecycleStatus,
  WebinarPublicationStatus,
} from '@prisma/client';
import { isApprovedRecordingUrl, isApprovedZoomUrl, isValidIanaTimezone } from './webinars.policy';

const accessTypeFilterSchema = z
  .string()
  .transform((v) => v.toUpperCase())
  .pipe(z.nativeEnum(WebinarAccessType));

const discoveryStatusSchema = z
  .string()
  .transform((v) => v.toLowerCase())
  .pipe(z.enum(['upcoming', 'ongoing', 'completed']));

export const ListWebinarsQuerySchema = z.object({
  status: discoveryStatusSchema.optional(),
  accessType: accessTypeFilterSchema.optional(),
  seriesId: z.string().uuid('Valid seriesId UUID required').optional(),
  search: z.string().trim().min(1).max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['scheduledStartAt', 'createdAt', 'pricePaise', 'title']).default('scheduledStartAt'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
});

export const AdminListWebinarsQuerySchema = z.object({
  publicationStatus: z.nativeEnum(WebinarPublicationStatus).optional(),
  lifecycleStatus: z.nativeEnum(WebinarLifecycleStatus).optional(),
  accessType: accessTypeFilterSchema.optional(),
  seriesId: z.string().uuid('Valid seriesId UUID required').optional(),
  search: z.string().trim().min(1).max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['scheduledStartAt', 'createdAt', 'pricePaise', 'title']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const WebinarIdOrSlugParamSchema = z.object({
  id: z.string().trim().min(1, 'Webinar ID or slug is required'),
});

export const WebinarUuidParamSchema = z.object({
  id: z.string().uuid('Valid webinar ID required'),
});

export const ListWebinarSeriesQuerySchema = z.object({
  search: z.string().trim().min(1).max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['createdAt', 'title']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const WebinarSeriesIdOrSlugParamSchema = z.object({
  id: z.string().trim().min(1, 'Series ID or slug is required'),
});

export const WebinarSeriesUuidParamSchema = z.object({
  id: z.string().uuid('Valid series ID required'),
});

export const ListMyWebinarsQuerySchema = z.object({
  status: discoveryStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const CreateWebinarSchema = z
  .object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(160)
      .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens')
      .optional(),
    shortDescription: z.string().trim().min(1, 'Short description is required').max(500),
    detailedDescription: z.string().trim().min(1, 'Detailed description is required').max(20000),
    bannerImageUrl: z.string().trim().url().nullable().optional(),
    bannerImageKey: z.string().trim().min(1).nullable().optional(),
    speakerName: z.string().trim().min(2, 'Speaker name is required').max(150),
    speakerDescription: z.string().trim().max(5000).nullable().optional(),
    scheduledStartAt: z.coerce.date(),
    durationMinutes: z.number().int().min(1, 'Duration must be at least 1 minute').max(1440),
    timezone: z
      .string()
      .trim()
      .min(1)
      .default('Asia/Kolkata')
      .refine(isValidIanaTimezone, 'Invalid IANA timezone'),
    zoomMeetingUrl: z
      .string()
      .trim()
      .url('Zoom meeting URL must be a valid URL')
      .refine(isApprovedZoomUrl, 'Zoom meeting URL must be an HTTPS Zoom link (e.g. https://zoom.us/j/...)')
      .nullable()
      .optional(),
    accessType: z.nativeEnum(WebinarAccessType).default('FREE'),
    pricePaise: z.number().int().min(0).default(0),
    currency: z
      .string()
      .trim()
      .length(3, 'Currency must be a 3-letter ISO code')
      .transform((c) => c.toUpperCase())
      .default('INR'),
    salesDeadlineAt: z.coerce.date().nullable().optional(),
    publicationStatus: z.nativeEnum(WebinarPublicationStatus).default('DRAFT'),
  })
  .superRefine((data, ctx) => {
    if (data.accessType === 'FREE' && data.pricePaise !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pricePaise'],
        message: 'Free webinars must have pricePaise equal to 0',
      });
    }
    if (data.accessType === 'PAID' && data.pricePaise <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pricePaise'],
        message: 'Paid webinars must have pricePaise greater than 0',
      });
    }
    if (data.salesDeadlineAt && data.salesDeadlineAt.getTime() > data.scheduledStartAt.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['salesDeadlineAt'],
        message: 'Sales deadline cannot be after scheduledStartAt',
      });
    }
  });

export const UpdateWebinarSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(160)
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens')
    .optional(),
  shortDescription: z.string().trim().min(1).max(500).optional(),
  detailedDescription: z.string().trim().min(1).max(20000).optional(),
  bannerImageUrl: z.string().trim().url().nullable().optional(),
  bannerImageKey: z.string().trim().min(1).nullable().optional(),
  speakerName: z.string().trim().min(2).max(150).optional(),
  speakerDescription: z.string().trim().max(5000).nullable().optional(),
  scheduledStartAt: z.coerce.date().optional(),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
  timezone: z
    .string()
    .trim()
    .min(1)
    .refine(isValidIanaTimezone, 'Invalid IANA timezone')
    .optional(),
  zoomMeetingUrl: z
    .string()
    .trim()
    .url('Zoom meeting URL must be a valid URL')
    .refine(isApprovedZoomUrl, 'Zoom meeting URL must be an HTTPS Zoom link (e.g. https://zoom.us/j/...)')
    .nullable()
    .optional(),
  accessType: z.nativeEnum(WebinarAccessType).optional(),
  pricePaise: z.number().int().min(0).optional(),
  currency: z
    .string()
    .trim()
    .length(3, 'Currency must be a 3-letter ISO code')
    .transform((c) => c.toUpperCase())
    .optional(),
  salesDeadlineAt: z.coerce.date().nullable().optional(),
  lifecycleStatus: z.nativeEnum(WebinarLifecycleStatus).optional(),
});

export const CreateWebinarSeriesSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(160)
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens')
    .optional(),
  description: z.string().trim().min(1, 'Description is required').max(10000),
  bannerImageUrl: z.string().trim().url().nullable().optional(),
  bannerImageKey: z.string().trim().min(1).nullable().optional(),
  publicationStatus: z.nativeEnum(WebinarPublicationStatus).default('DRAFT'),
});

export const AddSeriesSessionSchema = z.object({
  webinarId: z.string().uuid('Valid webinarId UUID required'),
  sessionOrder: z.number().int().min(1, 'sessionOrder must be at least 1'),
});

export const PurchaseWebinarBodySchema = z.object({
  idempotencyKey: z.string().trim().min(4).max(128).optional(),
});

const safeHttpUrl = z
  .string()
  .trim()
  .url('Must be a valid URL')
  .refine((u) => /^https?:\/\//i.test(u), 'Only http:// and https:// URLs are allowed');

export const UpdateWebinarSeriesSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(160)
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens')
    .optional(),
  description: z.string().trim().min(1).max(10000).optional(),
  bannerImageUrl: safeHttpUrl.nullable().optional(),
  bannerImageKey: z.string().trim().min(1).nullable().optional(),
});

export const ReorderSeriesSessionsSchema = z.object({
  sessionIds: z.array(z.string().uuid('Valid session ID required')).min(1),
});

export const SeriesSessionParamsSchema = z.object({
  id: z.string().uuid('Valid series ID required'),
  sessionId: z.string().uuid('Valid session ID required'),
});

export const AdminListPurchasesQuerySchema = z.object({
  webinarId: z.string().uuid().optional(),
  paymentStatus: z.enum(['PENDING', 'CAPTURED', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED']).optional(),
  entitlementStatus: z.enum(['ACTIVE', 'EXPIRED', 'REVOKED']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const AdminListRecordingsQuerySchema = z.object({
  webinarId: z.string().uuid().optional(),
  visibility: z.enum(['PUBLIC', 'ENTITLED_ONLY', 'PRIVATE']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const RecordingUuidParamSchema = z.object({
  recordingId: z.string().uuid('Valid recording ID required'),
});

const safeRecordingUrl = z
  .string()
  .trim()
  .url('Must be a valid URL')
  .refine(
    isApprovedRecordingUrl,
    'Recording URL must use HTTPS and belong to an approved hosting provider'
  );

export const GetWebinarRecordingQuerySchema = z.object({
  recordingId: z.string().uuid('Valid recordingId UUID required').optional(),
});

export const CreateWebinarRecordingSchema = z
  .object({
    title: z.string().trim().min(2, 'Recording title is required').max(200),
    recordingUrl: safeRecordingUrl.nullable().optional(),
    storageKey: z.string().trim().min(1).nullable().optional(),
    recordingType: z.enum(['MP4', 'HLS', 'YOUTUBE', 'ZOOM_CLOUD', 'STORAGE_FILE']).default('STORAGE_FILE'),
    visibility: z.enum(['PUBLIC', 'ENTITLED_ONLY', 'PRIVATE']).default('ENTITLED_ONLY'),
  })
  .superRefine((data, ctx) => {
    if (!data.recordingUrl && !data.storageKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['recordingUrl'],
        message: 'Either recordingUrl or storageKey is required',
      });
    }
  });

export const UpdateWebinarRecordingSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  recordingUrl: safeRecordingUrl.nullable().optional(),
  storageKey: z.string().trim().min(1).nullable().optional(),
  recordingType: z.enum(['MP4', 'HLS', 'YOUTUBE', 'ZOOM_CLOUD', 'STORAGE_FILE']).optional(),
  visibility: z.enum(['PUBLIC', 'ENTITLED_ONLY', 'PRIVATE']).optional(),
});

export type ListWebinarsQuery = z.infer<typeof ListWebinarsQuerySchema>;
export type AdminListWebinarsQuery = z.infer<typeof AdminListWebinarsQuerySchema>;
export type ListWebinarSeriesQuery = z.infer<typeof ListWebinarSeriesQuerySchema>;
export type ListMyWebinarsQuery = z.infer<typeof ListMyWebinarsQuerySchema>;
export type CreateWebinarInput = z.infer<typeof CreateWebinarSchema>;
export type UpdateWebinarInput = z.infer<typeof UpdateWebinarSchema>;
export type CreateWebinarSeriesInput = z.infer<typeof CreateWebinarSeriesSchema>;
export type AddSeriesSessionInput = z.infer<typeof AddSeriesSessionSchema>;
