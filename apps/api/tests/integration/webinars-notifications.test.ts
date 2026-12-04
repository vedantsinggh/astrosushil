import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app';
import { prisma } from '../../src/services/prisma.service';
import { fcmProvider } from '../../src/modules/notifications/fcm.provider';
import { notificationService } from '../../src/modules/notifications/notification.service';
import {
  formatWebinarScheduleInTimezone,
  webinarNotificationsService,
} from '../../src/modules/webinars/webinar-notifications.service';
import { createTestCustomerSession, deleteTestUsers, TestSession } from '../helpers/auth-session';

describe('Webinar Notifications & Background Scheduling Tests (Phase 7)', () => {
  let app: FastifyInstance;
  let adminSession: TestSession;
  let entitledUser: TestSession;
  let unentitledUser: TestSession;

  const createdUserIds: string[] = [];
  const createdWebinarIds: string[] = [];

  beforeAll(async () => {
    app = buildApp();
    await app.ready();

    adminSession = await createTestCustomerSession(app, { role: 'ADMIN', fullName: 'Notif Admin' });
    entitledUser = await createTestCustomerSession(app, { role: 'USER', fullName: 'Entitled Buyer' });
    unentitledUser = await createTestCustomerSession(app, { role: 'USER', fullName: 'Unentitled User' });

    createdUserIds.push(adminSession.user.id, entitledUser.user.id, unentitledUser.user.id);

    // Mock FCM so no real push notifications are ever sent
    vi.spyOn(fcmProvider, 'sendPushNotification').mockResolvedValue({
      success: true,
    });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (createdWebinarIds.length) {
      await prisma.notification.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.webinar.deleteMany({ where: { id: { in: createdWebinarIds } } });
    }
    await deleteTestUsers(createdUserIds);
    await app.close();
  });

  it('formats UTC timestamps in the webinar timezone cleanly', () => {
    const utc = new Date('2026-12-25T14:30:00.000Z');
    const ist = formatWebinarScheduleInTimezone(utc, 'Asia/Kolkata');
    expect(ist).toContain('Asia/Kolkata');
    expect(ist).toContain('8:00');
  });

  it('schedules announcement + 24h + 15m reminders on publish without duplicates, and handles reschedule & cancellation', async () => {
    const start1 = new Date(Date.now() + 48 * 60 * 60_000); // 48 hours from now
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
      payload: {
        title: 'Phase 7 Scheduled Webinar',
        shortDescription: 'Short',
        detailedDescription: 'Detailed',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: start1.toISOString(),
        durationMinutes: 60,
        timezone: 'Asia/Kolkata',
        zoomMeetingUrl: 'https://zoom.us/j/77766655544',
        accessType: 'PAID',
        pricePaise: 99900,
        publicationStatus: 'PUBLISHED',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const webinarId = createRes.json().data.webinar.id as string;
    createdWebinarIds.push(webinarId);

    const jobsAfterPublish = await prisma.webinarNotificationJob.findMany({
      where: { webinarId, status: 'PENDING' },
    });
    const types = jobsAfterPublish.map((j) => j.jobType).sort();
    expect(types).toEqual(['ANNOUNCEMENT', 'REMINDER_15M', 'REMINDER_24H']);

    // Re-calling onWebinarPublished (e.g. worker restart/duplicate trigger) must not create duplicate jobs
    const webinarRow = await prisma.webinar.findUniqueOrThrow({ where: { id: webinarId } });
    await webinarNotificationsService.onWebinarPublished(webinarRow);
    const jobsAfterDup = await prisma.webinarNotificationJob.findMany({
      where: { webinarId, status: 'PENDING' },
    });
    expect(jobsAfterDup).toHaveLength(3);

    // Reschedule webinar -> previous reminders cancelled, replacement reminders + RESCHEDULED scheduled
    const start2 = new Date(Date.now() + 72 * 60 * 60_000);
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/webinars/${webinarId}`,
      headers: adminSession.headers,
      payload: { scheduledStartAt: start2.toISOString() },
    });
    expect(patchRes.statusCode).toBe(200);

    const cancelledAfterReschedule = await prisma.webinarNotificationJob.count({
      where: { webinarId, status: 'CANCELLED', jobType: { in: ['REMINDER_24H', 'REMINDER_15M'] } },
    });
    expect(cancelledAfterReschedule).toBe(2);

    const pendingAfterReschedule = await prisma.webinarNotificationJob.findMany({
      where: { webinarId, status: 'PENDING' },
    });
    expect(pendingAfterReschedule.some((j) => j.jobType === 'RESCHEDULED')).toBe(true);
    expect(pendingAfterReschedule.filter((j) => j.jobType === 'REMINDER_24H')).toHaveLength(1);
    expect(pendingAfterReschedule.filter((j) => j.jobType === 'REMINDER_15M')).toHaveLength(1);

    // Cancel webinar -> pending reminders & announcements cancelled, CANCELLED job queued
    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinars/${webinarId}/cancel`,
      headers: adminSession.headers,
    });
    expect(cancelRes.statusCode).toBe(200);

    const pendingRemindersAfterCancel = await prisma.webinarNotificationJob.count({
      where: {
        webinarId,
        status: 'PENDING',
        jobType: { in: ['REMINDER_24H', 'REMINDER_15M', 'ANNOUNCEMENT'] },
      },
    });
    expect(pendingRemindersAfterCancel).toBe(0);

    const cancelJob = await prisma.webinarNotificationJob.findFirst({
      where: { webinarId, jobType: 'CANCELLED' },
    });
    expect(cancelJob).not.toBeNull();
  });

  it('enforces eligibility (active vs revoked), disabled preferences, purchase confirmation without Zoom URL, recording notifications, and worker restart recovery', async () => {
    const start = new Date(Date.now() + 2 * 60 * 60_000); // 2 hours ahead
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
      payload: {
        title: 'Phase 7 Eligibility Webinar',
        shortDescription: 'Short',
        detailedDescription: 'Detailed',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: start.toISOString(),
        durationMinutes: 60,
        timezone: 'Asia/Kolkata',
        zoomMeetingUrl: 'https://zoom.us/j/11122233344',
        accessType: 'PAID',
        pricePaise: 129900,
        publicationStatus: 'PUBLISHED',
      },
    });
    const webinarId = createRes.json().data.webinar.id as string;
    createdWebinarIds.push(webinarId);

    // Grant ACTIVE entitlement to entitledUser, and REVOKED to unentitledUser
    await prisma.webinarEntitlement.create({
      data: { userId: entitledUser.user.id, webinarId, source: 'PURCHASE', status: 'ACTIVE' },
    });
    await prisma.webinarEntitlement.create({
      data: { userId: unentitledUser.user.id, webinarId, source: 'PURCHASE', status: 'REVOKED', revokedAt: new Date() },
    });

    const webinarRow = await prisma.webinar.findUniqueOrThrow({ where: { id: webinarId } });
    const eligible = await webinarNotificationsService.resolveEligibleUserIds(webinarRow, 'REMINDER_15M');
    expect(eligible).toEqual([entitledUser.user.id]);

    // Purchase confirmation sends notification without Zoom URL
    const sendSpy = vi.spyOn(notificationService, 'sendNotification');
    await webinarNotificationsService.onWebinarPurchased(entitledUser.user.id, webinarId);
    const purchaseCall = sendSpy.mock.calls.find((c) => c[0].type === 'WEBINAR_PURCHASE_CONFIRMED');
    expect(purchaseCall).toBeDefined();
    expect(JSON.stringify(purchaseCall?.[0])).not.toContain('zoom.us');

    // Disabled notification preferences respected
    await prisma.notificationPreference.upsert({
      where: { userId: entitledUser.user.id },
      update: { pushEnabled: false, emailEnabled: false },
      create: { userId: entitledUser.user.id, pushEnabled: false, emailEnabled: false },
    });
    const prefResult = await notificationService.sendNotification({
      userId: entitledUser.user.id,
      type: 'WEBINAR_REMINDER_15M',
      entityId: webinarId,
      idempotencyKey: `pref-test:${webinarId}`,
      templateData: { webinarTitle: webinarRow.title },
    });
    expect(prefResult.channels.push?.status).toBe('SKIPPED');

    // Recording availability: PRIVATE skipped, ENTITLED_ONLY queued without recording URL in push
    await webinarNotificationsService.onRecordingAvailable(webinarId, 'rec-priv', 'PRIVATE');
    expect(
      await prisma.webinarNotificationJob.findFirst({ where: { webinarId, idempotencyKey: `webinar:rec:${webinarId}:rec-priv` } })
    ).toBeNull();

    const recRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinars/${webinarId}/recordings`,
      headers: adminSession.headers,
      payload: {
        title: 'Replay Video',
        recordingUrl: 'https://www.youtube.com/watch?v=replayPhase7',
        recordingType: 'YOUTUBE',
        visibility: 'ENTITLED_ONLY',
      },
    });
    expect(recRes.statusCode).toBe(201);
    const recJob = await prisma.webinarNotificationJob.findFirst({
      where: { webinarId, jobType: 'RECORDING_AVAILABLE' },
    });
    expect(recJob).not.toBeNull();

    // Worker restart recovery: stale PROCESSING job resets to PENDING
    await prisma.webinarNotificationJob.update({
      where: { id: recJob!.id },
      data: { status: 'PROCESSING', updatedAt: new Date(Date.now() - 20 * 60_000) },
    });
    await prisma.$executeRaw`
      UPDATE "webinar_notification_jobs"
      SET "updatedAt" = ${new Date(Date.now() - 20 * 60_000)}
      WHERE id = ${recJob!.id}
    `;
    const recovered = await webinarNotificationsService.recoverStaleProcessingJobs(10 * 60_000);
    expect(recovered).toBeGreaterThanOrEqual(1);

    const processed = await webinarNotificationsService.processDueJobs(new Date(Date.now() + 5000));
    expect(processed.sent).toBeGreaterThanOrEqual(1);
  });
});
