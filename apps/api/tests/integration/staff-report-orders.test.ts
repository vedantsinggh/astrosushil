import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'crypto';
import { FastifyInstance } from 'fastify';
import '@fastify/jwt';
import { buildApp } from '../../src/app';
import { prisma } from '../../src/services/prisma.service';
import { careerReportWorker } from '../../src/services/report-worker.service';
import { OrderStatus, Role } from '@prisma/client';
import { uniqueTestEmail, uniqueTestPhone } from '../helpers/auth-session';
import { INVOICE_COUNTER_KEY } from '../../src/modules/invoices/invoice-number';

/**
 * Admin "Order report for customer": every payment option, the payment-link webhook, mark paid,
 * cancel and the permission gate. Report generation is not run (the worker enqueue is stubbed).
 */
describe('Staff report orders (admin, on behalf of a customer)', () => {
  let app: FastifyInstance;
  const secret = 'staff_report_orders_webhook_secret';
  let adminHeaders: Record<string, string>;
  let userHeaders: Record<string, string>;
  let customer: { id: string };
  let profileId: string;
  const createdUserIds: string[] = [];
  let createdCounter = false;
  const enqueue = vi.spyOn(careerReportWorker, 'enqueueReportJob').mockImplementation(() => undefined as never);

  const savedKeyId = process.env.RAZORPAY_KEY_ID;
  const savedSecret = process.env.RAZORPAY_KEY_SECRET;
  const savedWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

  beforeAll(async () => {
    delete process.env.RAZORPAY_KEY_ID; // mock payment links, no gateway call
    process.env.RAZORPAY_KEY_SECRET = secret;
    process.env.RAZORPAY_WEBHOOK_SECRET = secret;
    app = buildApp();
    await app.ready();
    // Invoice numbers need the INV-AS counter; set one up for this suite if the database has none.
    if (!(await prisma.invoiceCounter.findUnique({ where: { key: INVOICE_COUNTER_KEY } }))) {
      await prisma.invoiceCounter.create({ data: { key: INVOICE_COUNTER_KEY, lastValue: 900000n, initializedBy: 'staff-report-orders.test' } });
      createdCounter = true;
    }

    const admin = await prisma.user.create({ data: { email: uniqueTestEmail('sro-admin'), fullName: 'SRO Admin', role: Role.SUPER_ADMIN } });
    customer = await prisma.user.create({ data: { email: uniqueTestEmail('sro-cust'), phoneNumber: uniqueTestPhone(), fullName: 'SRO Customer', role: Role.USER } });
    createdUserIds.push(admin.id, customer.id);
    const sign = (u: { id: string; role: Role }) => `Bearer ${(app as any).jwt.sign({ sub: u.id, id: u.id, role: u.role })}`;
    adminHeaders = { authorization: sign(admin) };
    userHeaders = { authorization: `Bearer ${(app as any).jwt.sign({ sub: customer.id, id: customer.id, role: Role.USER })}` };

    const profile = await prisma.birthProfile.create({
      data: {
        userId: customer.id,
        name: 'SRO Customer',
        dateOfBirth: '1990-05-15',
        timeOfBirth: '10:30:00',
        latitude: 28.6139,
        longitude: 77.209,
        timezone: 'Asia/Kolkata',
        placeName: 'New Delhi, India',
        gender: 'male',
      },
    });
    profileId = profile.id;
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { OR: [{ id: { in: createdUserIds } }, { email: { startsWith: 'sro-new' } }] }, select: { id: true } });
    const ids = users.map((u) => u.id);
    const orders = await prisma.order.findMany({ where: { userId: { in: ids } }, select: { id: true } });
    const orderIds = orders.map((o) => o.id);
    await prisma.report.deleteMany({ where: { userId: { in: ids } } });
    await prisma.fulfillmentUnit.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.paymentTransaction.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.invoice.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.birthProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdCounter) await prisma.invoiceCounter.delete({ where: { key: INVOICE_COUNTER_KEY } });
    process.env.RAZORPAY_KEY_ID = savedKeyId;
    process.env.RAZORPAY_KEY_SECRET = savedSecret;
    process.env.RAZORPAY_WEBHOOK_SECRET = savedWebhookSecret;
    await app.close();
  });

  const create = (payload: Record<string, unknown>, headers = adminHeaders) =>
    app.inject({ method: 'POST', url: '/api/v1/admin/report-orders', headers, payload });

  const item = { reportId: 'mini-horoscope', language: 'en', person: { birthProfileId: '' } };
  const itemFor = () => ({ ...item, person: { birthProfileId: profileId } });

  it('refuses a customer (permission is checked on the server)', async () => {
    const res = await create({ userId: customer.id, item: itemFor(), payment: { option: 'PAY_LATER' } }, userHeaders);
    expect(res.statusCode).toBe(403);
  });

  it('MANUAL: paid at once with an INV-AS invoice and a report job', async () => {
    enqueue.mockClear();
    const res = await create({ userId: customer.id, item: itemFor(), payment: { option: 'MANUAL', received: { method: 'UPI', reference: 'UTR123' } } });
    expect(res.statusCode).toBe(201);
    const order = JSON.parse(res.body).data;
    expect(order.status).toBe('PAID');
    expect(order.paymentMethod).toBe('MANUAL');
    expect(order.amountPaise).toBeGreaterThan(0);
    expect(order.invoiceNumber).toMatch(/^INV-AS\//);
    expect(order.received).toMatchObject({ method: 'UPI', reference: 'UTR123' });
    const reports = await prisma.report.findMany({ where: { orderId: order.id } });
    expect(reports).toHaveLength(1);
    expect(reports[0].birthProfileId).toBe(profileId);
    expect(enqueue).toHaveBeenCalledTimes(1);
    const txn = await prisma.paymentTransaction.findFirst({ where: { orderId: order.id } });
    expect(txn?.status).toBe('SUCCESS');
  });

  it('COMPLIMENTARY: ₹0, paid, no invoice number used', async () => {
    const res = await create({ userId: customer.id, item: itemFor(), payment: { option: 'COMPLIMENTARY' } });
    expect(res.statusCode).toBe(201);
    const order = JSON.parse(res.body).data;
    expect(order.status).toBe('PAID');
    expect(order.amountPaise).toBe(0);
    expect(order.invoiceNumber).toBeNull();
    const invoice = await prisma.invoice.findUnique({ where: { orderId: order.id } });
    expect(invoice?.status).toBe('NOT_REQUIRED');
    expect(await prisma.report.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('PAY_LATER for a new customer with new birth details, then mark paid (once)', async () => {
    const res = await create({
      name: 'SRO New Customer',
      phone: uniqueTestPhone(),
      email: uniqueTestEmail('sro-new'),
      item: {
        reportId: 'mini-horoscope',
        language: 'hi',
        person: {
          details: {
            fullName: 'SRO New Person',
            dateOfBirth: '1988-01-20',
            timeOfBirth: '06:15:00',
            birthPlace: 'Mumbai, India',
            gender: 'female',
            latitude: 19.076,
            longitude: 72.8777,
            timezone: 'Asia/Kolkata',
          },
        },
      },
      payment: { option: 'PAY_LATER' },
    });
    expect(res.statusCode).toBe(201);
    const order = JSON.parse(res.body).data;
    createdUserIds.push(order.customer.id);
    expect(order.status).toBe('PENDING');
    expect(order.report.language).toBe('hi');
    expect(await prisma.birthProfile.count({ where: { userId: order.customer.id } })).toBe(1);
    expect(await prisma.report.count({ where: { orderId: order.id } })).toBe(0);

    const paid = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/report-orders/${order.id}/mark-paid`,
      headers: adminHeaders,
      payload: { received: { method: 'CASH' } },
    });
    expect(paid.statusCode).toBe(200);
    const paidOrder = JSON.parse(paid.body).data;
    expect(paidOrder.status).toBe('PAID');
    expect(paidOrder.invoiceNumber).toMatch(/^INV-AS\//);
    expect(await prisma.report.count({ where: { orderId: order.id } })).toBe(1);

    const again = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/report-orders/${order.id}/mark-paid`,
      headers: adminHeaders,
      payload: { received: { method: 'CASH' } },
    });
    expect(again.statusCode).toBe(409);
  });

  it('PAYMENT_LINK: link created; payment_link.paid webhook settles it and creates the report', async () => {
    const res = await create({ userId: customer.id, item: itemFor(), payment: { option: 'PAYMENT_LINK', notifySms: false, notifyEmail: false } });
    expect(res.statusCode).toBe(201);
    const order = JSON.parse(res.body).data;
    expect(order.status).toBe('PENDING');
    expect(order.paymentLink.shortUrl).toContain('https://');

    const linkOrderId = `order_link_${crypto.randomBytes(5).toString('hex')}`;
    const paymentId = `pay_link_${crypto.randomBytes(5).toString('hex')}`;
    const rawBody = JSON.stringify({
      event: 'payment_link.paid',
      id: `evt_${crypto.randomBytes(6).toString('hex')}`,
      payload: {
        payment_link: { entity: { id: order.paymentLink.id, reference_id: order.id, order_id: linkOrderId, status: 'paid' } },
        payment: { entity: { id: paymentId, order_id: linkOrderId, amount: order.amountPaise, currency: 'INR', status: 'captured' } },
      },
    });
    const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const wh = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/razorpay',
      headers: { 'x-razorpay-signature': signature, 'content-type': 'application/json' },
      payload: rawBody,
    });
    expect(wh.statusCode).toBe(200);

    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(stored.status).toBe(OrderStatus.PAID);
    expect(stored.paymentMethod).toBe('RAZORPAY');
    expect(stored.razorpayPaymentId).toBe(paymentId);
    expect(await prisma.report.count({ where: { orderId: order.id } })).toBe(1);
    expect((await prisma.invoice.findUnique({ where: { orderId: order.id } }))?.number).toMatch(/^INV-AS\//);
  });

  it('cancels a waiting order; a paid order cannot be cancelled', async () => {
    const res = await create({ userId: customer.id, item: itemFor(), payment: { option: 'PAY_LATER' } });
    const order = JSON.parse(res.body).data;
    const cancel = await app.inject({ method: 'POST', url: `/api/v1/admin/report-orders/${order.id}/cancel`, headers: adminHeaders });
    expect(cancel.statusCode).toBe(200);
    expect(JSON.parse(cancel.body).data.status).toBe('CANCELLED');

    const paid = await prisma.order.findFirstOrThrow({ where: { userId: customer.id, status: OrderStatus.PAID } });
    const refused = await app.inject({ method: 'POST', url: `/api/v1/admin/report-orders/${paid.id}/cancel`, headers: adminHeaders });
    expect(refused.statusCode).toBe(409);
  });

  it('lists staff orders and filters waiting ones', async () => {
    const all = await app.inject({ method: 'GET', url: '/api/v1/admin/report-orders?status=ALL', headers: adminHeaders });
    expect(all.statusCode).toBe(200);
    const body = JSON.parse(all.body).data;
    expect(body.total).toBeGreaterThanOrEqual(5);
    const cancelled = await app.inject({ method: 'GET', url: '/api/v1/admin/report-orders?status=CANCELLED', headers: adminHeaders });
    expect(JSON.parse(cancelled.body).data.items.every((o: { status: string }) => o.status === 'CANCELLED')).toBe(true);
  });
});
