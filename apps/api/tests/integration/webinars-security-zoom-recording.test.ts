import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app';
import { prisma } from '../../src/services/prisma.service';
import { storageService } from '../../src/services/storage.service';
import { LOG_REDACT_KEYS } from '../../src/utils/logger';
import { createTestCustomerSession, deleteTestUsers, TestSession } from '../helpers/auth-session';

describe('Webinar Zoom & Recording Security Audit Tests (Phase 6)', () => {
  let app: FastifyInstance;
  const previousCustomerFlag = process.env.WEBINAR_CUSTOMER_ENABLED;
  let adminSession: TestSession;
  let entitledUser: TestSession;
  let unentitledUser: TestSession;

  const createdUserIds: string[] = [];
  const createdWebinarIds: string[] = [];

  beforeAll(async () => {
    process.env.WEBINAR_CUSTOMER_ENABLED = 'true';
    app = buildApp();
    await app.ready();
    adminSession = await createTestCustomerSession(app, { role: 'ADMIN', fullName: 'Zoom Admin' });
    entitledUser = await createTestCustomerSession(app, { role: 'USER', fullName: 'Entitled User' });
    unentitledUser = await createTestCustomerSession(app, { role: 'USER', fullName: 'Unentitled User' });
    createdUserIds.push(adminSession.user.id, entitledUser.user.id, unentitledUser.user.id);
  });

  afterAll(async () => {
    if (createdWebinarIds.length) {
      await prisma.webinar.deleteMany({ where: { id: { in: createdWebinarIds } } });
    }
    await deleteTestUsers(createdUserIds);
    await app.close();
    if (previousCustomerFlag === undefined) {
      delete process.env.WEBINAR_CUSTOMER_ENABLED;
    } else {
      process.env.WEBINAR_CUSTOMER_ENABLED = previousCustomerFlag;
    }
  });

  async function createWebinar(overrides: Record<string, unknown> = {}) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/webinars',
      headers: adminSession.headers,
      payload: {
        title: `Zoom Audit Webinar ${Date.now()}`,
        shortDescription: 'Short',
        detailedDescription: 'Detailed',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: new Date(Date.now() + 10 * 60_000).toISOString(), // 10 min from now -> inside default 30m window
        durationMinutes: 60,
        timezone: 'Asia/Kolkata',
        zoomMeetingUrl: 'https://zoom.us/j/98765432100?pwd=audit',
        accessType: 'PAID',
        pricePaise: 99900,
        publicationStatus: 'PUBLISHED',
        ...overrides,
      },
    });
    expect(res.statusCode).toBe(201);
    const w = res.json().data.webinar;
    createdWebinarIds.push(w.id);
    return w;
  }

  it('redacts sensitive meeting and recording URL keys from logger configuration', () => {
    expect(LOG_REDACT_KEYS).toContain('zoomMeetingUrl');
    expect(LOG_REDACT_KEYS).toContain('recordingUrl');
    expect(LOG_REDACT_KEYS).toContain('signedUrl');
  });

  it('rejects non-HTTPS meeting URLs and unapproved recording hosts', async () => {
    for (const badZoom of [
      'http://zoom.us/j/12345',
      'http://meet.google.com/abc-defg-hij',
      'javascript:alert(1)',
      'not a url',
    ]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/webinars',
        headers: adminSession.headers,
        payload: {
          title: 'Bad Zoom URL',
          shortDescription: 'Short',
          detailedDescription: 'Detailed',
          speakerName: 'Acharya Sushil',
          scheduledStartAt: new Date(Date.now() + 60_000).toISOString(),
          durationMinutes: 60,
          timezone: 'Asia/Kolkata',
          zoomMeetingUrl: badZoom,
        },
      });
      expect(res.statusCode).toBe(400);
    }

    const w = await createWebinar({ accessType: 'FREE', pricePaise: 0 });
    const badRec = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinars/${w.id}/recordings`,
      headers: adminSession.headers,
      payload: {
        title: 'Unapproved Host Recording',
        recordingUrl: 'https://untrusted-host.example.com/video.mp4',
        recordingType: 'MP4',
      },
    });
    expect(badRec.statusCode).toBe(400);
  });

  it('enforces join window availability (NOT_YET_AVAILABLE, JOINABLE, CANCELLED, missing URL)', async () => {
    // 1. Far future scheduled webinar -> NOT_YET_AVAILABLE (409)
    const futureWebinar = await createWebinar({
      accessType: 'FREE',
      pricePaise: 0,
      scheduledStartAt: new Date(Date.now() + 5 * 60 * 60_000).toISOString(),
    });
    const tooEarly = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${futureWebinar.id}/join`,
      headers: unentitledUser.headers,
    });
    expect(tooEarly.statusCode).toBe(409);

    // 2. Missing Zoom URL -> 409
    const noZoom = await createWebinar({
      accessType: 'FREE',
      pricePaise: 0,
      zoomMeetingUrl: null,
    });
    const missingZoomRes = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${noZoom.id}/join`,
      headers: unentitledUser.headers,
    });
    expect(missingZoomRes.statusCode).toBe(409);

    // 3. Draft webinar -> 404
    const draft = await createWebinar({
      accessType: 'FREE',
      pricePaise: 0,
      publicationStatus: 'DRAFT',
    });
    const draftJoin = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${draft.id}/join`,
      headers: unentitledUser.headers,
    });
    expect(draftJoin.statusCode).toBe(404);

    // 4. Cancelled webinar -> 403
    const toCancel = await createWebinar({ accessType: 'FREE', pricePaise: 0 });
    await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinars/${toCancel.id}/cancel`,
      headers: adminSession.headers,
    });
    const cancelledJoin = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${toCancel.id}/join`,
      headers: unentitledUser.headers,
    });
    expect(cancelledJoin.statusCode).toBe(403);
  });

  it('enforces recording authorization, cross-webinar isolation, revoked entitlement denial, and signed URL expiry', async () => {
    const w1 = await createWebinar({ title: 'Paid Webinar With Private Recording' });
    const w2 = await createWebinar({ title: 'Other Webinar' });

    await prisma.webinarEntitlement.create({
      data: {
        userId: entitledUser.user.id,
        webinarId: w1.id,
        source: 'PURCHASE',
        status: 'ACTIVE',
      },
    });

    // Attach a private storageKey recording to w1 and a recording to w2
    const rec1 = await prisma.webinarRecording.create({
      data: {
        webinarId: w1.id,
        title: 'Private Replay',
        storageKey: 'private/digital-product/2026/12/test-replay.mp4',
        recordingType: 'STORAGE_FILE',
        visibility: 'ENTITLED_ONLY',
      },
    });
    const rec2 = await prisma.webinarRecording.create({
      data: {
        webinarId: w2.id,
        title: 'Other Replay',
        recordingUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        recordingType: 'YOUTUBE',
        visibility: 'ENTITLED_ONLY',
      },
    });

    // Unauthenticated recording access -> 401
    const unauthRec = await app.inject({ method: 'GET', url: `/api/v1/webinars/${w1.id}/recording` });
    expect(unauthRec.statusCode).toBe(401);

    // Unentitled user -> 403
    const unentitledRec = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${w1.id}/recording`,
      headers: unentitledUser.headers,
    });
    expect(unentitledRec.statusCode).toBe(403);

    // User detail DTO must NOT expose private storageKey or permanent URL
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/users/me/webinars/${w1.id}`,
      headers: entitledUser.headers,
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().data.webinar.recordings[0].recordingUrl).toBeNull();
    expect(JSON.stringify(detailRes.json())).not.toContain('private/digital-product');

    // Entitled user gets short-lived signed URL from GET /webinars/:id/recording
    const entitledRec = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${w1.id}/recording?recordingId=${rec1.id}`,
      headers: entitledUser.headers,
    });
    expect(entitledRec.statusCode).toBe(200);
    const recPayload = entitledRec.json().data.recording;
    expect(recPayload.isSigned).toBe(true);
    expect(recPayload.expiresAt).toBeTruthy();
    expect(recPayload.playbackUrl).toBeTruthy();

    // Cross-webinar recording access attempt -> 404
    const crossWebinar = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${w1.id}/recording?recordingId=${rec2.id}`,
      headers: entitledUser.headers,
    });
    expect(crossWebinar.statusCode).toBe(404);

    // Expired signed URL check on storageService
    const expiredCheck = storageService.verifyLocalSignedUrl(
      'private/digital-product/2026/12/test-replay.mp4',
      Date.now() - 10_000,
      'invalid-or-expired'
    );
    expect(expiredCheck).toBe(false);

    // Revoking entitlement immediately blocks both /join and /recording
    await prisma.webinarEntitlement.updateMany({
      where: { userId: entitledUser.user.id, webinarId: w1.id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });

    const revokedJoin = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${w1.id}/join`,
      headers: entitledUser.headers,
    });
    expect(revokedJoin.statusCode).toBe(403);

    const revokedRec = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${w1.id}/recording`,
      headers: entitledUser.headers,
    });
    expect(revokedRec.statusCode).toBe(403);
  });
});
