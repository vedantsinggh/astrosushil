import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app';
import { prisma } from '../../src/services/prisma.service';
import { createTestCustomerSession, deleteTestUsers, TestSession } from '../helpers/auth-session';

describe('Webinar Admin Operations Integration Tests (Phase 3)', () => {
  const testNow = new Date('2035-01-01T00:00:00.000Z');
  let app: FastifyInstance;
  let adminSession: TestSession;
  let userSession: TestSession;

  const createdUserIds: string[] = [];
  const createdWebinarIds: string[] = [];
  const createdSeriesIds: string[] = [];

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(testNow);
    app = buildApp();
    await app.ready();
    adminSession = await createTestCustomerSession(app, { role: 'ADMIN', fullName: 'Admin Phase 3' });
    userSession = await createTestCustomerSession(app, { role: 'USER', fullName: 'User Phase 3' });
    createdUserIds.push(adminSession.user.id, userSession.user.id);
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
  });

  it('enforces admin-only access on stats, analytics, purchases, and recordings endpoints', async () => {
    for (const path of [
      '/api/v1/admin/webinars/stats',
      '/api/v1/admin/webinars/analytics',
      '/api/v1/admin/webinars/purchases',
      '/api/v1/admin/webinars/recordings',
    ]) {
      const res = await app.inject({ method: 'GET', url: path, headers: userSession.headers });
      expect(res.statusCode).toBe(403);
    }
  });

  it('omits zoomMeetingUrl from admin listing, supports unpublish, series reorder/remove, and recordings CRUD', async () => {
    const w1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
      payload: {
        title: 'Phase 3 Admin Webinar 1',
        shortDescription: 'Short 1',
        detailedDescription: 'Detail 1',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: '2035-01-12T12:00:00.000Z',
        durationMinutes: 60,
        timezone: 'Asia/Kolkata',
        zoomMeetingUrl: 'https://zoom.us/j/admin-secret-1',
        accessType: 'PAID',
        pricePaise: 99900,
        publicationStatus: 'PUBLISHED',
      },
    });
    expect(w1Res.statusCode).toBe(201);
    const w1Id = w1Res.json().data.webinar.id as string;
    createdWebinarIds.push(w1Id);

    const w2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
      payload: {
        title: 'Phase 3 Admin Webinar 2',
        shortDescription: 'Short 2',
        detailedDescription: 'Detail 2',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: '2035-01-13T12:00:00.000Z',
        durationMinutes: 60,
        timezone: 'Asia/Kolkata',
        accessType: 'FREE',
        pricePaise: 0,
        publicationStatus: 'PUBLISHED',
      },
    });
    const w2Id = w2Res.json().data.webinar.id as string;
    createdWebinarIds.push(w2Id);

    // Admin listing must NOT expose zoomMeetingUrl
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
    });
    expect(listRes.statusCode).toBe(200);
    const listed = listRes.json().data.items.find((x: any) => x.id === w1Id);
    expect(listed.zoomMeetingUrl).toBeNull();

    // Admin detail DOES return zoomMeetingUrl
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/admin/webinars/${w1Id}`,
      headers: adminSession.headers,
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().data.webinar.zoomMeetingUrl).toBe('https://zoom.us/j/admin-secret-1');

    // Unpublish
    const unpub = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinars/${w1Id}/unpublish`,
      headers: adminSession.headers,
    });
    expect(unpub.statusCode).toBe(200);
    expect(unpub.json().data.webinar.publicationStatus).toBe('DRAFT');

    // Series creation, add 2 sessions, reorder, remove
    const sRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinar-series',
      headers: adminSession.headers,
      payload: { title: 'Phase 3 Series', description: 'Series desc' },
    });
    const seriesId = sRes.json().data.series.id as string;
    createdSeriesIds.push(seriesId);

    const add1 = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinar-series/${seriesId}/sessions`,
      headers: adminSession.headers,
      payload: { webinarId: w1Id, sessionOrder: 1 },
    });
    const add2 = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinar-series/${seriesId}/sessions`,
      headers: adminSession.headers,
      payload: { webinarId: w2Id, sessionOrder: 2 },
    });
    const sess1Id = add1.json().data.session.id as string;
    const sess2Id = add2.json().data.session.id as string;

    const reorder = await app.inject({
      method: 'PUT',
      url: `/api/v1/admin/webinar-series/${seriesId}/sessions/reorder`,
      headers: adminSession.headers,
      payload: { sessionIds: [sess2Id, sess1Id] },
    });
    expect(reorder.statusCode).toBe(200);

    const removeSess = await app.inject({
      method: 'DELETE',
      url: `/api/v1/admin/webinar-series/${seriesId}/sessions/${sess1Id}`,
      headers: adminSession.headers,
    });
    expect(removeSess.statusCode).toBe(200);

    // Reject unsafe javascript: recording URL
    const unsafeRec = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinars/${w1Id}/recordings`,
      headers: adminSession.headers,
      payload: {
        title: 'Bad Recording',
        recordingUrl: 'javascript:alert(1)',
        recordingType: 'MP4',
        visibility: 'ENTITLED_ONLY',
      },
    });
    expect(unsafeRec.statusCode).toBe(400);

    // Create, update, list, delete recording
    const createRec = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinars/${w1Id}/recordings`,
      headers: adminSession.headers,
      payload: {
        title: 'Session Replay',
        recordingUrl: 'https://www.youtube.com/watch?v=testReplay123',
        recordingType: 'YOUTUBE',
        visibility: 'ENTITLED_ONLY',
      },
    });
    expect(createRec.statusCode).toBe(201);
    const recId = createRec.json().data.recording.id as string;

    const patchRec = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/webinars/recordings/${recId}`,
      headers: adminSession.headers,
      payload: { visibility: 'PUBLIC' },
    });
    expect(patchRec.statusCode).toBe(200);
    expect(patchRec.json().data.recording.visibility).toBe('PUBLIC');

    const statsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/webinars/stats',
      headers: adminSession.headers,
    });
    expect(statsRes.statusCode).toBe(200);
    expect(statsRes.json().data.totalWebinars).toBeGreaterThanOrEqual(2);
    expect(statsRes.json().data.availableRecordings).toBeGreaterThanOrEqual(1);

    const analyticsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/webinars/analytics',
      headers: adminSession.headers,
    });
    expect(analyticsRes.statusCode).toBe(200);
    expect(analyticsRes.json().data.summary).toBeDefined();

    const purchasesRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/webinars/purchases',
      headers: adminSession.headers,
    });
    expect(purchasesRes.statusCode).toBe(200);

    const delRec = await app.inject({
      method: 'DELETE',
      url: `/api/v1/admin/webinars/recordings/${recId}`,
      headers: adminSession.headers,
    });
    expect(delRec.statusCode).toBe(200);
  });
});
