import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app';
import { prisma } from '../../src/services/prisma.service';
import { createTestCustomerSession, deleteTestUsers, TestSession } from '../helpers/auth-session';

describe('Webinar Module Integration Tests (Phase 1)', () => {
  const testNow = new Date('2035-01-01T00:00:00.000Z');
  const previousCustomerFlag = process.env.WEBINAR_CUSTOMER_ENABLED;
  let app: FastifyInstance;
  let adminSession: TestSession;
  let supportSession: TestSession;
  let userSession: TestSession;
  let otherUserSession: TestSession;

  const createdUserIds: string[] = [];
  const createdWebinarIds: string[] = [];
  const createdSeriesIds: string[] = [];

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(testNow);
    process.env.WEBINAR_CUSTOMER_ENABLED = 'true';
    app = buildApp();
    await app.ready();

    adminSession = await createTestCustomerSession(app, { role: 'ADMIN', fullName: 'Test Admin' });
    supportSession = await createTestCustomerSession(app, { role: 'SUPPORT', fullName: 'Test Support' });
    userSession = await createTestCustomerSession(app, { role: 'USER', fullName: 'Test User' });
    otherUserSession = await createTestCustomerSession(app, { role: 'USER', fullName: 'Other User' });

    createdUserIds.push(
      adminSession.user.id,
      supportSession.user.id,
      userSession.user.id,
      otherUserSession.user.id
    );
  });

  afterAll(async () => {
    if (createdSeriesIds.length) {
      await prisma.webinarSeries.deleteMany({ where: { id: { in: createdSeriesIds } } });
    }
    if (createdWebinarIds.length) {
      await prisma.webinar.deleteMany({ where: { id: { in: createdWebinarIds } } });
    }
    await deleteTestUsers(createdUserIds);
    await app.close();
    vi.useRealTimers();
    if (previousCustomerFlag === undefined) {
      delete process.env.WEBINAR_CUSTOMER_ENABLED;
    } else {
      process.env.WEBINAR_CUSTOMER_ENABLED = previousCustomerFlag;
    }
  });

  it('keeps customer webinar routes unavailable when the feature flag is off', async () => {
    process.env.WEBINAR_CUSTOMER_ENABLED = 'false';
    const disabledApp = buildApp();
    await disabledApp.ready();

    try {
      expect((await disabledApp.inject({ method: 'GET', url: '/api/v1/webinars' })).statusCode).toBe(404);
      expect((await disabledApp.inject({ method: 'GET', url: '/api/v1/users/me/webinars' })).statusCode).toBe(404);
      expect((await disabledApp.inject({ method: 'GET', url: '/api/v1/admin/webinars' })).statusCode).toBe(401);
    } finally {
      await disabledApp.close();
      process.env.WEBINAR_CUSTOMER_ENABLED = 'true';
    }
  });

  it('enforces authentication (401) and admin authorization (403) on protected routes', async () => {
    const unauthAdmin = await app.inject({ method: 'GET', url: '/api/v1/admin/webinars' });
    expect(unauthAdmin.statusCode).toBe(401);

    const unauthUser = await app.inject({ method: 'GET', url: '/api/v1/users/me/webinars' });
    expect(unauthUser.statusCode).toBe(401);

    const userOnAdmin = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/webinars',
      headers: userSession.headers,
    });
    expect(userOnAdmin.statusCode).toBe(403);

    const supportCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: supportSession.headers,
      payload: {
        title: 'Support Cannot Create',
        shortDescription: 'Short',
        detailedDescription: 'Detailed',
        speakerName: 'Astro Sushil',
        scheduledStartAt: '2035-01-07T12:00:00.000Z',
        durationMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
    });
    expect(supportCreate.statusCode).toBe(403);
  });

  it('creates, updates, publishes, and filters webinars, and never exposes Zoom URLs publicly', async () => {
    const zoomUrl = 'https://zoom.us/j/99988877766?pwd=secret';
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
      payload: {
        title: 'Nadi Astrology Live Session',
        shortDescription: 'Learn BNN fundamentals',
        detailedDescription: 'Deep dive into Brihaspati Nandi Nadi principles.',
        speakerName: 'Acharya Sushil',
        speakerDescription: 'Senior Astrologer',
        scheduledStartAt: '2035-01-12T14:30:00.000Z',
        durationMinutes: 90,
        timezone: 'Asia/Kolkata',
        zoomMeetingUrl: zoomUrl,
        accessType: 'FREE',
        pricePaise: 0,
        currency: 'INR',
        publicationStatus: 'DRAFT',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdBody = createRes.json();
    const webinarId = createdBody.data.webinar.id as string;
    createdWebinarIds.push(webinarId);
    expect(createdBody.data.webinar.zoomMeetingUrl).toBe(zoomUrl);
    expect(createdBody.data.webinar.publicationStatus).toBe('DRAFT');

    // Draft webinar must not appear in public discovery
    const publicBeforePublish = await app.inject({ method: 'GET', url: `/api/v1/webinars/${webinarId}` });
    expect(publicBeforePublish.statusCode).toBe(404);

    // Publish webinar
    const publishRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinars/${webinarId}/publish`,
      headers: adminSession.headers,
    });
    expect(publishRes.statusCode).toBe(200);
    expect(publishRes.json().data.webinar.publicationStatus).toBe('PUBLISHED');

    // Public detail returns webinar WITHOUT zoomMeetingUrl
    const publicDetail = await app.inject({ method: 'GET', url: `/api/v1/webinars/${webinarId}` });
    expect(publicDetail.statusCode).toBe(200);
    const publicWebinar = publicDetail.json().data.webinar;
    expect(publicWebinar.id).toBe(webinarId);
    expect(publicWebinar).not.toHaveProperty('zoomMeetingUrl');
    expect(JSON.stringify(publicDetail.json())).not.toContain('zoom.us');

    // Public list also never exposes zoomMeetingUrl
    const publicList = await app.inject({ method: 'GET', url: '/api/v1/webinars?status=upcoming&accessType=FREE' });
    expect(publicList.statusCode).toBe(200);
    expect(JSON.stringify(publicList.json())).not.toContain('zoom.us');

    // Authenticated user gets access to FREE webinar (including zoomMeetingUrl) without registration record
    const userDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/users/me/webinars/${webinarId}`,
      headers: userSession.headers,
    });
    expect(userDetail.statusCode).toBe(200);
    expect(userDetail.json().data.webinar.access.hasAccess).toBe(true);
    expect(userDetail.json().data.webinar.access.reason).toBe('FREE_WEBINAR');
    expect(userDetail.json().data.webinar.zoomMeetingUrl).toBe(zoomUrl);
  });

  it('rejects scheduling a webinar in the past', async () => {
    const pastStart = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
      payload: {
        title: 'Past Date Webinar',
        shortDescription: 'Should be rejected',
        detailedDescription: 'Admin must not schedule a webinar in the past.',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: pastStart,
        durationMinutes: 60,
        timezone: 'Asia/Kolkata',
        accessType: 'FREE',
        pricePaise: 0,
        publicationStatus: 'DRAFT',
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('does not auto-mark past scheduledStartAt webinars as LIVE and rejects invalid lifecycle transitions', async () => {
    const pastStart = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const created = await prisma.webinar.create({
      data: {
        title: 'Past Start Still Scheduled',
        slug: `past-start-still-scheduled-${Date.now()}`,
        shortDescription: 'Should remain SCHEDULED',
        detailedDescription: 'Testing explicit lifecycle transitions.',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: pastStart,
        durationMinutes: 60,
        timezone: 'Asia/Kolkata',
        accessType: 'FREE',
        pricePaise: 0,
        publicationStatus: 'PUBLISHED',
        publishedAt: new Date(),
        createdById: adminSession.user.id,
      },
    });
    const webinarId = created.id;
    createdWebinarIds.push(webinarId);
    expect(created.lifecycleStatus).toBe('SCHEDULED');

    // Invalid transition: SCHEDULED -> COMPLETED directly
    const invalidTransition = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/webinars/${webinarId}`,
      headers: adminSession.headers,
      payload: { lifecycleStatus: 'COMPLETED' },
    });
    expect(invalidTransition.statusCode).toBe(409);

    // Valid transition: SCHEDULED -> LIVE -> COMPLETED
    const toLive = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/webinars/${webinarId}`,
      headers: adminSession.headers,
      payload: { lifecycleStatus: 'LIVE' },
    });
    expect(toLive.statusCode).toBe(200);
    expect(toLive.json().data.webinar.lifecycleStatus).toBe('LIVE');

    const toCompleted = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/webinars/${webinarId}`,
      headers: adminSession.headers,
      payload: { lifecycleStatus: 'COMPLETED' },
    });
    expect(toCompleted.statusCode).toBe(200);
    expect(toCompleted.json().data.webinar.lifecycleStatus).toBe('COMPLETED');

    // Cannot cancel a COMPLETED webinar
    const cancelCompleted = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinars/${webinarId}/cancel`,
      headers: adminSession.headers,
    });
    expect(cancelCompleted.statusCode).toBe(409);
  });

  it('supports series creation, session ordering, series filtering, and rejects duplicates', async () => {
    const seriesRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinar-series',
      headers: adminSession.headers,
      payload: {
        title: 'Vedic Mastery Series',
        description: 'Multi-part astrology webinar series',
        publicationStatus: 'PUBLISHED',
      },
    });
    expect(seriesRes.statusCode).toBe(201);
    const seriesId = seriesRes.json().data.series.id as string;
    createdSeriesIds.push(seriesId);

    const w1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
      payload: {
        title: 'Series Session One',
        shortDescription: 'Session 1',
        detailedDescription: 'Session 1 details',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: '2035-01-13T10:00:00.000Z',
        durationMinutes: 60,
        timezone: 'Asia/Kolkata',
        accessType: 'PAID',
        pricePaise: 99900,
        publicationStatus: 'PUBLISHED',
      },
    });
    const w1Id = w1Res.json().data.webinar.id as string;
    createdWebinarIds.push(w1Id);

    const w2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
      payload: {
        title: 'Series Session Two',
        shortDescription: 'Session 2',
        detailedDescription: 'Session 2 details',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: '2035-01-14T10:00:00.000Z',
        durationMinutes: 60,
        timezone: 'Asia/Kolkata',
        accessType: 'PAID',
        pricePaise: 149900,
        publicationStatus: 'PUBLISHED',
      },
    });
    const w2Id = w2Res.json().data.webinar.id as string;
    createdWebinarIds.push(w2Id);

    // Add session 1
    const s1 = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinar-series/${seriesId}/sessions`,
      headers: adminSession.headers,
      payload: { webinarId: w1Id, sessionOrder: 1 },
    });
    expect(s1.statusCode).toBe(201);

    // Duplicate webinar in same series rejected
    const dupWebinar = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinar-series/${seriesId}/sessions`,
      headers: adminSession.headers,
      payload: { webinarId: w1Id, sessionOrder: 2 },
    });
    expect(dupWebinar.statusCode).toBe(409);

    // Duplicate sessionOrder in same series rejected
    const dupOrder = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinar-series/${seriesId}/sessions`,
      headers: adminSession.headers,
      payload: { webinarId: w2Id, sessionOrder: 1 },
    });
    expect(dupOrder.statusCode).toBe(409);

    // Invalid sessionOrder <= 0 rejected
    const badOrder = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinar-series/${seriesId}/sessions`,
      headers: adminSession.headers,
      payload: { webinarId: w2Id, sessionOrder: 0 },
    });
    expect(badOrder.statusCode).toBe(400);

    // Add session 2 properly
    const s2 = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinar-series/${seriesId}/sessions`,
      headers: adminSession.headers,
      payload: { webinarId: w2Id, sessionOrder: 2 },
    });
    expect(s2.statusCode).toBe(201);

    // Filter webinars by seriesId + pagination
    const filtered = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars?seriesId=${seriesId}&accessType=PAID&page=1&limit=1&sortBy=pricePaise&sortOrder=desc`,
    });
    expect(filtered.statusCode).toBe(200);
    const filteredData = filtered.json().data;
    expect(filteredData.items).toHaveLength(1);
    expect(filteredData.items[0].id).toBe(w2Id);
    expect(filteredData.pagination).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });

    // Public series detail
    const seriesDetail = await app.inject({ method: 'GET', url: `/api/v1/webinar-series/${seriesId}` });
    expect(seriesDetail.statusCode).toBe(200);
    expect(seriesDetail.json().data.series.sessions).toHaveLength(2);
    expect(JSON.stringify(seriesDetail.json())).not.toContain('zoomMeetingUrl');
  });

  it('enforces paid webinar entitlement access, DB constraints, and soft-archive on delete', async () => {
    const paidZoom = 'https://zoom.us/j/paid-webinar-secret';
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
      payload: {
        title: 'Paid Exclusive Webinar',
        shortDescription: 'Paid session',
        detailedDescription: 'Paid session details',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: '2035-01-15T15:00:00.000Z',
        durationMinutes: 120,
        timezone: 'Asia/Kolkata',
        zoomMeetingUrl: paidZoom,
        accessType: 'PAID',
        pricePaise: 199900,
        publicationStatus: 'PUBLISHED',
      },
    });
    const paidId = createRes.json().data.webinar.id as string;
    createdWebinarIds.push(paidId);

    // Unentitled user does NOT receive zoomMeetingUrl
    const unentitled = await app.inject({
      method: 'GET',
      url: `/api/v1/users/me/webinars/${paidId}`,
      headers: otherUserSession.headers,
    });
    expect(unentitled.statusCode).toBe(200);
    expect(unentitled.json().data.webinar.access.hasAccess).toBe(false);
    expect(unentitled.json().data.webinar.access.reason).toBe('PAYMENT_REQUIRED');
    expect(unentitled.json().data.webinar.zoomMeetingUrl).toBeNull();

    // Grant ACTIVE entitlement
    await prisma.webinarEntitlement.create({
      data: {
        userId: userSession.user.id,
        webinarId: paidId,
        source: 'ADMIN_GRANT',
        status: 'ACTIVE',
      },
    });

    // Duplicate ACTIVE entitlement for same (userId, webinarId) must fail at DB level
    await expect(
      prisma.webinarEntitlement.create({
        data: {
          userId: userSession.user.id,
          webinarId: paidId,
          source: 'PURCHASE',
          status: 'ACTIVE',
        },
      })
    ).rejects.toThrow();

    // Entitled user receives zoomMeetingUrl
    const entitled = await app.inject({
      method: 'GET',
      url: `/api/v1/users/me/webinars/${paidId}`,
      headers: userSession.headers,
    });
    expect(entitled.statusCode).toBe(200);
    expect(entitled.json().data.webinar.access.hasAccess).toBe(true);
    expect(entitled.json().data.webinar.zoomMeetingUrl).toBe(paidZoom);

    // Deleting a webinar with entitlements archives it instead of hard-deleting
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/admin/webinars/${paidId}`,
      headers: adminSession.headers,
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json().data).toEqual({ deleted: false, archived: true });
  });
});
