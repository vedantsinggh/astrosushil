import { EntitlementStatus, Prisma, Webinar, WebinarNotificationJob, WebinarNotificationJobType } from '@prisma/client';
import { prisma } from '../../services/prisma.service';
import { logger } from '../../utils/logger';
import { notificationService } from '../notifications/notification.service';
import type { NotificationType } from '../notifications/notification.types';

const MAX_JOB_ATTEMPTS = 3;

export function formatWebinarScheduleInTimezone(instant: Date, timezone: string): string {
  try {
    return `${new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone,
    }).format(instant)} (${timezone})`;
  } catch {
    return `${instant.toISOString()} (UTC)`;
  }
}

async function createJobIdempotent(data: Prisma.WebinarNotificationJobCreateInput): Promise<void> {
  try {
    await prisma.webinarNotificationJob.create({ data });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return;
    }
    throw err;
  }
}

function mapJobTypeToNotificationType(jobType: WebinarNotificationJobType): NotificationType {
  switch (jobType) {
    case 'ANNOUNCEMENT':
      return 'WEBINAR_ANNOUNCEMENT';
    case 'PURCHASE_CONFIRMATION':
      return 'WEBINAR_PURCHASE_CONFIRMED';
    case 'REMINDER_24H':
      return 'WEBINAR_REMINDER_24H';
    case 'REMINDER_15M':
      return 'WEBINAR_REMINDER_15M';
    case 'RESCHEDULED':
      return 'WEBINAR_RESCHEDULED';
    case 'CANCELLED':
      return 'WEBINAR_CANCELLED';
    case 'RECORDING_AVAILABLE':
      return 'WEBINAR_RECORDING_AVAILABLE';
  }
}

export const webinarNotificationsService = {
  async scheduleRemindersForWebinar(
    webinar: Pick<Webinar, 'id' | 'scheduledStartAt' | 'publicationStatus' | 'lifecycleStatus'>,
    now: Date = new Date()
  ): Promise<void> {
    if (webinar.publicationStatus !== 'PUBLISHED' || webinar.lifecycleStatus !== 'SCHEDULED') {
      return;
    }

    const startMs = webinar.scheduledStartAt.getTime();
    const iso = webinar.scheduledStartAt.toISOString();
    const at24h = new Date(startMs - 24 * 60 * 60 * 1000);
    const at15m = new Date(startMs - 15 * 60 * 1000);

    if (at24h.getTime() > now.getTime()) {
      await createJobIdempotent({
        webinar: { connect: { id: webinar.id } },
        jobType: 'REMINDER_24H',
        scheduledFor: at24h,
        idempotencyKey: `webinar:rem24h:${webinar.id}:${iso}`,
      });
    }

    if (at15m.getTime() > now.getTime()) {
      await createJobIdempotent({
        webinar: { connect: { id: webinar.id } },
        jobType: 'REMINDER_15M',
        scheduledFor: at15m,
        idempotencyKey: `webinar:rem15m:${webinar.id}:${iso}`,
      });
    }
  },

  async cancelPendingReminders(webinarId: string, includeAnnouncements = false): Promise<number> {
    const types: WebinarNotificationJobType[] = includeAnnouncements
      ? ['REMINDER_24H', 'REMINDER_15M', 'ANNOUNCEMENT']
      : ['REMINDER_24H', 'REMINDER_15M'];

    const res = await prisma.webinarNotificationJob.updateMany({
      where: {
        webinarId,
        jobType: { in: types },
        status: 'PENDING',
      },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
      },
    });
    return res.count;
  },

  async onWebinarPublished(webinar: Webinar): Promise<void> {
    const now = new Date();
    await createJobIdempotent({
      webinar: { connect: { id: webinar.id } },
      jobType: 'ANNOUNCEMENT',
      scheduledFor: now,
      idempotencyKey: `webinar:announce:${webinar.id}`,
    });
    await this.scheduleRemindersForWebinar(webinar, now);
  },

  async onWebinarRescheduled(webinar: Webinar): Promise<void> {
    await this.cancelPendingReminders(webinar.id, false);
    if (webinar.publicationStatus === 'PUBLISHED' && webinar.lifecycleStatus === 'SCHEDULED') {
      const now = new Date();
      await this.scheduleRemindersForWebinar(webinar, now);
      await createJobIdempotent({
        webinar: { connect: { id: webinar.id } },
        jobType: 'RESCHEDULED',
        scheduledFor: now,
        idempotencyKey: `webinar:rescheduled:${webinar.id}:${webinar.scheduledStartAt.toISOString()}`,
      });
    }
  },

  async onWebinarCancelled(webinar: Webinar): Promise<void> {
    await this.cancelPendingReminders(webinar.id, true);
    await createJobIdempotent({
      webinar: { connect: { id: webinar.id } },
      jobType: 'CANCELLED',
      scheduledFor: new Date(),
      idempotencyKey: `webinar:cancelled:${webinar.id}`,
    });
  },

  async onWebinarPurchased(userId: string, webinarId: string): Promise<void> {
    const webinar = await prisma.webinar.findUnique({ where: { id: webinarId } });
    if (!webinar) return;
    const scheduledDisplay = formatWebinarScheduleInTimezone(webinar.scheduledStartAt, webinar.timezone);

    await notificationService.sendNotification({
      userId,
      type: 'WEBINAR_PURCHASE_CONFIRMED',
      entityId: webinar.id,
      idempotencyKey: `webinar:purchase:${userId}:${webinar.id}`,
      route: `/webinars/${webinar.slug}`,
      templateData: {
        webinarTitle: webinar.title,
        scheduledDisplay,
        route: `/webinars/${webinar.slug}`,
      },
    });
  },

  async onRecordingAvailable(webinarId: string, recordingId: string, visibility: string): Promise<void> {
    if (visibility === 'PRIVATE') return;
    await createJobIdempotent({
      webinar: { connect: { id: webinarId } },
      jobType: 'RECORDING_AVAILABLE',
      scheduledFor: new Date(),
      idempotencyKey: `webinar:rec:${webinarId}:${recordingId}`,
      payload: { recordingId },
    });
  },

  async resolveEligibleUserIds(webinar: Webinar, jobType: WebinarNotificationJobType): Promise<string[]> {
    if (jobType === 'ANNOUNCEMENT' || webinar.accessType === 'FREE') {
      const users = await prisma.user.findMany({
        where: { role: 'USER' },
        select: { id: true },
        take: 1000,
      });
      return users.map((u) => u.id);
    }

    // PAID webinar reminders, reschedules, cancellations, recordings -> ONLY active entitlements
    const entitlements = await prisma.webinarEntitlement.findMany({
      where: {
        webinarId: webinar.id,
        status: EntitlementStatus.ACTIVE,
      },
      select: { userId: true },
    });
    return [...new Set(entitlements.map((e) => e.userId))];
  },

  async executeJob(job: WebinarNotificationJob, now: Date = new Date()): Promise<'SENT' | 'CANCELLED'> {
    const webinar = await prisma.webinar.findUnique({ where: { id: job.webinarId } });
    if (!webinar) {
      await prisma.webinarNotificationJob.update({
        where: { id: job.id },
        data: { status: 'CANCELLED', cancelledAt: now },
      });
      return 'CANCELLED';
    }

    const isReminderOrAnnouncement =
      job.jobType === 'REMINDER_24H' || job.jobType === 'REMINDER_15M' || job.jobType === 'ANNOUNCEMENT';

    if (isReminderOrAnnouncement) {
      if (webinar.publicationStatus !== 'PUBLISHED' || webinar.lifecycleStatus === 'CANCELLED') {
        await prisma.webinarNotificationJob.update({
          where: { id: job.id },
          data: { status: 'CANCELLED', cancelledAt: now },
        });
        return 'CANCELLED';
      }
      if (webinar.scheduledStartAt.getTime() < now.getTime()) {
        await prisma.webinarNotificationJob.update({
          where: { id: job.id },
          data: { status: 'CANCELLED', cancelledAt: now },
        });
        return 'CANCELLED';
      }
    }

    const userIds = job.userId ? [job.userId] : await this.resolveEligibleUserIds(webinar, job.jobType);
    const notifType = mapJobTypeToNotificationType(job.jobType);
    const scheduledDisplay = formatWebinarScheduleInTimezone(webinar.scheduledStartAt, webinar.timezone);

    for (const userId of userIds) {
      await notificationService.sendNotification({
        userId,
        type: notifType,
        entityId: webinar.id,
        idempotencyKey: `${job.idempotencyKey}:${userId}`,
        route: `/webinars/${webinar.slug}`,
        templateData: {
          webinarTitle: webinar.title,
          scheduledDisplay,
          route: `/webinars/${webinar.slug}`,
        },
      });
    }

    await prisma.webinarNotificationJob.update({
      where: { id: job.id },
      data: {
        status: 'SENT',
        processedAt: now,
      },
    });
    return 'SENT';
  },

  async recoverStaleProcessingJobs(staleMs: number = 10 * 60_000): Promise<number> {
    const cutoff = new Date(Date.now() - staleMs);
    const res = await prisma.webinarNotificationJob.updateMany({
      where: {
        status: 'PROCESSING',
        updatedAt: { lt: cutoff },
      },
      data: { status: 'PENDING' },
    });
    return res.count;
  },

  async processDueJobs(now: Date = new Date()): Promise<{ processed: number; sent: number; failed: number }> {
    const dueJobs = await prisma.webinarNotificationJob.findMany({
      where: {
        status: 'PENDING',
        scheduledFor: { lte: now },
      },
      orderBy: { scheduledFor: 'asc' },
      take: 25,
    });

    let sent = 0;
    let failed = 0;

    for (const candidate of dueJobs) {
      const claimed = await prisma.webinarNotificationJob.updateMany({
        where: { id: candidate.id, status: 'PENDING' },
        data: { status: 'PROCESSING' },
      });
      if (claimed.count === 0) continue;

      try {
        const outcome = await this.executeJob(candidate, now);
        if (outcome === 'SENT') sent += 1;
      } catch (err) {
        failed += 1;
        const nextAttempts = candidate.attempts + 1;
        const terminal = nextAttempts >= MAX_JOB_ATTEMPTS;
        const msg = err instanceof Error ? err.message : String(err);
        logger.error({ jobId: candidate.id, attempts: nextAttempts, err: msg }, '[WebinarNotifications] Job failed');
        await prisma.webinarNotificationJob.update({
          where: { id: candidate.id },
          data: {
            status: terminal ? 'FAILED' : 'PENDING',
            attempts: nextAttempts,
            lastError: msg,
            scheduledFor: terminal ? candidate.scheduledFor : new Date(now.getTime() + nextAttempts * 60_000),
          },
        });
      }
    }

    return { processed: dueJobs.length, sent, failed };
  },
};
