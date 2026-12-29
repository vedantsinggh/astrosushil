import crypto from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app';
import { prisma } from '../../src/services/prisma.service';
import { createTestCustomerSession, deleteTestUsers, TestSession } from '../helpers/auth-session';

const RAZORPAY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'test_razorpay_secret_for_local_development_12345';
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || RAZORPAY_SECRET;

function signRazorpayPayment(orderId: string, paymentId: string): string {
  return crypto.createHmac('sha256', RAZORPAY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
}

function signWebhookPayload(rawBody: string): string {
  return crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex');
}

describe('Webinar Payments & Entitlement Security Integration Tests (Phase 2)', () => {
  let app: FastifyInstance;
  const previousCustomerFlag = process.env.WEBINAR_CUSTOMER_ENABLED;
  let adminSession: TestSession;
  let userA: TestSession;
  let userB: TestSession;

  const createdUserIds: string[] = [];
  const createdWebinarIds: string[] = [];
  const createdOrderIds: string[] = [];

  beforeAll(async () => {
    process.env.WEBINAR_CUSTOMER_ENABLED = 'true';
    process.env.RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || 'rzp_test_webinar_key';
    process.env.RAZORPAY_KEY_SECRET = RAZORPAY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;

    app = buildApp();
    await app.ready();

    adminSession = await createTestCustomerSession(app, { role: 'ADMIN', fullName: 'Webinar Admin' });
    userA = await createTestCustomerSession(app, { role: 'USER', fullName: 'Webinar Buyer A' });
    userB = await createTestCustomerSession(app, { role: 'USER', fullName: 'Webinar User B' });

    createdUserIds.push(adminSession.user.id, userA.user.id, userB.user.id);
  });

  afterAll(async () => {
    if (createdOrderIds.length) {
      await prisma.fulfillmentUnit.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.refund.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.invoice.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.paymentTransaction.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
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
        title: `Paid Webinar ${Date.now()}`,
        shortDescription: 'Short desc',
        detailedDescription: 'Detailed desc',
        speakerName: 'Acharya Sushil',
        scheduledStartAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        durationMinutes: 90,
        timezone: 'Asia/Kolkata',
        zoomMeetingUrl: 'https://zoom.us/j/webinar-phase2-secret',
        accessType: 'PAID',
        pricePaise: 149900,
        currency: 'INR',
        publicationStatus: 'PUBLISHED',
        ...overrides,
      },
    });
    expect(res.statusCode).toBe(201);
    const id = res.json().data.webinar.id as string;
    createdWebinarIds.push(id);
    return res.json().data.webinar;
  }

  it('grants free published webinar access without payment or entitlement record, and blocks free purchase', async () => {
    const freeWebinar = await createWebinar({
      title: 'Free Published Webinar',
      accessType: 'FREE',
      pricePaise: 0,
      publicationStatus: 'PUBLISHED',
    });

    const accessRes = await app.inject({
      method: 'GET',
      url: `/api/v1/users/me/webinars/${freeWebinar.id}`,
      headers: userA.headers,
    });
    expect(accessRes.statusCode).toBe(200);
    expect(accessRes.json().data.webinar.access.hasAccess).toBe(true);
    expect(accessRes.json().data.webinar.zoomMeetingUrl).toBe('https://zoom.us/j/webinar-phase2-secret');

    const entitlementCount = await prisma.webinarEntitlement.count({
      where: { userId: userA.user.id, webinarId: freeWebinar.id },
    });
    expect(entitlementCount).toBe(0);

    const purchaseFree = await app.inject({
      method: 'POST',
      url: `/api/v1/webinars/${freeWebinar.id}/purchase`,
      headers: userA.headers,
      payload: {},
    });
    expect(purchaseFree.statusCode).toBe(400);
  });

  it('rejects purchasing unpublished, cancelled, or past-deadline webinars', async () => {
    const draft = await createWebinar({ title: 'Draft Paid Webinar', publicationStatus: 'DRAFT' });
    const draftRes = await app.inject({
      method: 'POST',
      url: `/api/v1/webinars/${draft.id}/purchase`,
      headers: userA.headers,
    });
    expect(draftRes.statusCode).toBe(404);

    const toCancel = await createWebinar({ title: 'Cancelled Paid Webinar' });
    await app.inject({
      method: 'POST',
      url: `/api/v1/admin/webinars/${toCancel.id}/cancel`,
      headers: adminSession.headers,
    });
    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/webinars/${toCancel.id}/purchase`,
      headers: userA.headers,
    });
    expect(cancelRes.statusCode).toBe(409);

    const expired = await createWebinar({
      title: 'Expired Sales Deadline Webinar',
      salesDeadlineAt: '2026-01-01T00:00:00.000Z',
    });
    const expiredRes = await app.inject({
      method: 'POST',
      url: `/api/v1/webinars/${expired.id}/purchase`,
      headers: userA.headers,
    });
    expect(expiredRes.statusCode).toBe(409);
  });

  it('enforces server-authoritative pricing, blocks cross-user verification, grants entitlement on verify, and blocks duplicate purchase', async () => {
    const webinar = await createWebinar({ title: 'Server Priced Webinar', pricePaise: 199900 });

    // Even if frontend sends tampered price/amount, server ignores it and charges 199900
    const purchaseRes = await app.inject({
      method: 'POST',
      url: `/api/v1/webinars/${webinar.id}/purchase`,
      headers: userA.headers,
      payload: {
        pricePaise: 100,
        amount: 100,
      },
    });
    expect(purchaseRes.statusCode).toBe(201);
    const { order, payment } = purchaseRes.json().data;
    createdOrderIds.push(order.id);

    expect(order.amount).toBe(199900);
    expect(payment.amount).toBe(199900);

    // Pending payment must NOT grant access
    const pendingAccess = await app.inject({
      method: 'GET',
      url: `/api/v1/users/me/webinars/${webinar.id}`,
      headers: userA.headers,
    });
    expect(pendingAccess.json().data.webinar.access.hasAccess).toBe(false);
    expect(pendingAccess.json().data.webinar.zoomMeetingUrl).toBeNull();

    // User B cannot verify User A's payment order
    const payId = `pay_test_${Date.now()}`;
    const validSig = signRazorpayPayment(order.razorpayOrderId, payId);
    const crossUserVerify = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/verify',
      headers: userB.headers,
      payload: {
        orderId: order.id,
        razorpayOrderId: order.razorpayOrderId,
        razorpayPaymentId: payId,
        razorpaySignature: validSig,
      },
    });
    expect([403, 404]).toContain(crossUserVerify.statusCode);

    // Invalid signature rejected and does not grant access
    const badSigVerify = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/verify',
      headers: userA.headers,
      payload: {
        orderId: order.id,
        razorpayOrderId: order.razorpayOrderId,
        razorpayPaymentId: payId,
        razorpaySignature: 'forged_signature',
      },
    });
    expect(badSigVerify.statusCode).toBe(400);

    // Valid verification by User A grants entitlement atomically
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/verify',
      headers: userA.headers,
      payload: {
        orderId: order.id,
        razorpayOrderId: order.razorpayOrderId,
        razorpayPaymentId: payId,
        razorpaySignature: validSig,
      },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().order.status).toBe('PAID');

    const entitlement = await prisma.webinarEntitlement.findFirst({
      where: { userId: userA.user.id, webinarId: webinar.id, status: 'ACTIVE' },
    });
    expect(entitlement).not.toBeNull();
    expect(entitlement?.orderId).toBe(order.id);
    expect(entitlement?.paymentTransactionId).not.toBeNull();

    // User A now has access + Zoom URL
    const entitledAccess = await app.inject({
      method: 'GET',
      url: `/api/v1/users/me/webinars/${webinar.id}`,
      headers: userA.headers,
    });
    expect(entitledAccess.statusCode).toBe(200);
    expect(entitledAccess.json().data.webinar.access.hasAccess).toBe(true);
    expect(entitledAccess.json().data.webinar.zoomMeetingUrl).toBe('https://zoom.us/j/webinar-phase2-secret');

    // Protected join endpoint: 401 unauth, 403 unentitled User B, 200 entitled User A
    const unauthJoin = await app.inject({ method: 'GET', url: `/api/v1/webinars/${webinar.id}/join` });
    expect(unauthJoin.statusCode).toBe(401);
    const unentitledJoin = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${webinar.id}/join`,
      headers: userB.headers,
    });
    expect(unentitledJoin.statusCode).toBe(403);
    const entitledJoin = await app.inject({
      method: 'GET',
      url: `/api/v1/webinars/${webinar.id}/join`,
      headers: userA.headers,
    });
    expect(entitledJoin.statusCode).toBe(200);
    expect(entitledJoin.json().data.zoomMeetingUrl).toBe('https://zoom.us/j/webinar-phase2-secret');

    // User B still does NOT have access
    const userBAccess = await app.inject({
      method: 'GET',
      url: `/api/v1/users/me/webinars/${webinar.id}`,
      headers: userB.headers,
    });
    expect(userBAccess.json().data.webinar.access.hasAccess).toBe(false);
    expect(userBAccess.json().data.webinar.zoomMeetingUrl).toBeNull();

    // Already entitled User A cannot purchase again
    const dupPurchase = await app.inject({
      method: 'POST',
      url: `/api/v1/webinars/${webinar.id}/purchase`,
      headers: userA.headers,
    });
    expect(dupPurchase.statusCode).toBe(409);
  });

  it('handles webhook payment.captured idempotently, payment.failed without access, and refund.processed revocation', async () => {
    const webinar = await createWebinar({ title: 'Webhook & Refund Webinar', pricePaise: 249900 });

    // 1. Failed payment webhook must NOT grant access
    const failOrderRes = await app.inject({
      method: 'POST',
      url: `/api/v1/webinars/${webinar.id}/purchase`,
      headers: userB.headers,
    });
    const failOrder = failOrderRes.json().data.order;
    createdOrderIds.push(failOrder.id);

    const failPayload = JSON.stringify({
      event_id: `evt_fail_${Date.now()}`,
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: `pay_fail_${Date.now()}`,
            order_id: failOrder.razorpayOrderId,
            amount: 249900,
            currency: 'INR',
            status: 'failed',
          },
        },
      },
    });
    const failWebhook = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/razorpay',
      headers: {
        'content-type': 'application/json',
        'x-razorpay-signature': signWebhookPayload(failPayload),
      },
      payload: failPayload,
    });
    expect(failWebhook.statusCode).toBe(200);

    const failAccess = await app.inject({
      method: 'GET',
      url: `/api/v1/users/me/webinars/${webinar.id}`,
      headers: userB.headers,
    });
    expect(failAccess.json().data.webinar.access.hasAccess).toBe(false);

    // 2. Capture webhook grants entitlement, and duplicate webhook does not duplicate entitlement
    const capOrderRes = await app.inject({
      method: 'POST',
      url: `/api/v1/webinars/${webinar.id}/purchase`,
      headers: userB.headers,
    });
    const capOrder = capOrderRes.json().data.order;
    createdOrderIds.push(capOrder.id);

    const capPaymentId = `pay_cap_${Date.now()}`;
    const capPayload1 = JSON.stringify({
      event_id: `evt_cap_1_${Date.now()}`,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: capPaymentId,
            order_id: capOrder.razorpayOrderId,
            amount: 249900,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const capRes1 = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/razorpay',
      headers: {
        'content-type': 'application/json',
        'x-razorpay-signature': signWebhookPayload(capPayload1),
      },
      payload: capPayload1,
    });
    expect(capRes1.statusCode).toBe(200);

    // Second event with a DIFFERENT event_id for the same already-PAID order
    const capPayload2 = JSON.stringify({
      event_id: `evt_cap_2_${Date.now()}`,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: capPaymentId,
            order_id: capOrder.razorpayOrderId,
            amount: 249900,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const capRes2 = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/razorpay',
      headers: {
        'content-type': 'application/json',
        'x-razorpay-signature': signWebhookPayload(capPayload2),
      },
      payload: capPayload2,
    });
    expect(capRes2.statusCode).toBe(200);

    const entitlementsAfterCap = await prisma.webinarEntitlement.findMany({
      where: { userId: userB.user.id, webinarId: webinar.id, status: 'ACTIVE' },
    });
    expect(entitlementsAfterCap).toHaveLength(1);

    // 3. Full refund webhook revokes entitlement and blocks access
    const refundPayload = JSON.stringify({
      event_id: `evt_ref_${Date.now()}`,
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: `rfnd_${Date.now()}`,
            payment_id: capPaymentId,
            amount: 249900,
            status: 'processed',
          },
        },
      },
    });
    const refundWebhook = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/razorpay',
      headers: {
        'content-type': 'application/json',
        'x-razorpay-signature': signWebhookPayload(refundPayload),
      },
      payload: refundPayload,
    });
    expect(refundWebhook.statusCode).toBe(200);

    const revokedEnt = await prisma.webinarEntitlement.findUnique({
      where: { id: entitlementsAfterCap[0].id },
    });
    expect(revokedEnt?.status).toBe('REVOKED');
    expect(revokedEnt?.revokedAt).not.toBeNull();

    const accessAfterRefund = await app.inject({
      method: 'GET',
      url: `/api/v1/users/me/webinars/${webinar.id}`,
      headers: userB.headers,
    });
    expect(accessAfterRefund.json().data.webinar.access.hasAccess).toBe(false);
    expect(accessAfterRefund.json().data.webinar.zoomMeetingUrl).toBeNull();
  });
});
