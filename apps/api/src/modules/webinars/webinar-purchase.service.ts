import crypto from 'crypto';
import {
  EntitlementStatus,
  FulfillmentStatus,
  FulfillmentType,
  OrderItemType,
  OrderStatus,
  PaymentStatus,
} from '@prisma/client';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../errors/app-error';
import { paymentService } from '../../services/payment.service';
import { prisma } from '../../services/prisma.service';
import { getRazorpayPublicKeyId } from '../payments/razorpay-public-key';
import { transactionsService } from '../transactions/transactions.service';
import { webinarsRepository } from './webinars.repository';

export interface InitiateWebinarPurchaseInput {
  idempotencyKey?: string;
}

export const webinarPurchaseService = {
  /**
   * Initiates a paid webinar purchase using server-authoritative pricing and the existing
   * Razorpay + Order + PaymentTransaction pipeline.
   */
  async initiatePurchase(
    userId: string,
    webinarIdOrSlug: string,
    input: InitiateWebinarPurchaseInput = {}
  ) {
    if (input.idempotencyKey) {
      const existingOrder = await prisma.order.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { items: true },
      });
      if (existingOrder) {
        if (existingOrder.userId !== userId) {
          throw new ForbiddenError('Idempotency key belongs to another user');
        }
        const razorpayKey = getRazorpayPublicKeyId();
        return {
          order: {
            id: existingOrder.id,
            orderId: existingOrder.id,
            razorpayOrderId: existingOrder.razorpayOrderId,
            amount: existingOrder.amount,
            amountPaise: existingOrder.amount,
            currency: existingOrder.currency,
            status: existingOrder.status,
            paymentStatus: existingOrder.paymentStatus,
          },
          payment: {
            razorpayOrderId: existingOrder.razorpayOrderId,
            amount: existingOrder.amount,
            currency: existingOrder.currency,
            key: razorpayKey,
          },
          razorpayConfig: {
            key: razorpayKey,
            orderId: existingOrder.razorpayOrderId,
            amount: existingOrder.amount,
            currency: existingOrder.currency,
          },
        };
      }
    }

    const webinar = await webinarsRepository.findPublicWebinarByIdOrSlug(webinarIdOrSlug);
    if (!webinar) {
      throw new NotFoundError('Webinar not found');
    }

    if (webinar.lifecycleStatus === 'CANCELLED') {
      throw new ConflictError('Cancelled webinars cannot be purchased');
    }

    if (webinar.lifecycleStatus === 'COMPLETED') {
      throw new ConflictError('Completed webinars cannot be purchased');
    }

    if (webinar.accessType !== 'PAID' || webinar.pricePaise <= 0) {
      throw new ValidationError('Free webinars do not require a purchase');
    }

    if (webinar.salesDeadlineAt && new Date().getTime() > webinar.salesDeadlineAt.getTime()) {
      throw new ConflictError('Registration and sales deadline for this webinar has passed');
    }

    const existingEntitlement = await prisma.webinarEntitlement.findFirst({
      where: {
        userId,
        webinarId: webinar.id,
        status: EntitlementStatus.ACTIVE,
      },
      select: { id: true },
    });

    if (existingEntitlement) {
      throw new ConflictError('You already have active access to this webinar');
    }

    const razorpayKey = getRazorpayPublicKeyId();
    const receipt = `webinar_${webinar.id.slice(0, 8)}_${crypto.randomBytes(4).toString('hex')}`;

    const razorpayOrder = await paymentService.createRazorpayOrder(
      webinar.pricePaise,
      webinar.currency,
      receipt,
      {
        userId,
        webinarId: webinar.id,
        webinarSlug: webinar.slug,
      }
    );

    const createdOrder = await prisma.$transaction(async (tx) => {
      const order = await tx.order.create({
        data: {
          userId,
          razorpayOrderId: razorpayOrder.id,
          amount: webinar.pricePaise,
          subtotal: webinar.pricePaise,
          taxAmount: 0,
          discountAmount: 0,
          currency: webinar.currency,
          paidCurrency: webinar.currency,
          paidAmountMinor: webinar.pricePaise,
          status: OrderStatus.PENDING,
          paymentStatus: PaymentStatus.PENDING,
          fulfillmentStatus: FulfillmentStatus.UNFULFILLED,
          idempotencyKey: input.idempotencyKey ?? null,
          notes: `Webinar purchase: ${webinar.title}`,
          metadata: {
            webinarId: webinar.id,
            webinarSlug: webinar.slug,
          },
          items: {
            create: [
              {
                itemType: OrderItemType.WEBINAR,
                catalogId: webinar.id,
                title: webinar.title,
                description: webinar.shortDescription,
                quantity: 1,
                unitPrice: webinar.pricePaise,
                taxRate: 0,
                taxAmount: 0,
                taxInclusive: true,
                totalAmount: webinar.pricePaise,
                currency: webinar.currency,
                fulfillmentType: FulfillmentType.DIGITAL,
                fulfillmentStatus: FulfillmentStatus.UNFULFILLED,
                metadata: {
                  webinarId: webinar.id,
                  webinarSlug: webinar.slug,
                },
              },
            ],
          },
        },
        include: { items: true },
      });

      await transactionsService.recordAttempt(tx, order);

      return order;
    });

    return {
      webinar: {
        id: webinar.id,
        title: webinar.title,
        slug: webinar.slug,
        pricePaise: webinar.pricePaise,
        currency: webinar.currency,
      },
      order: {
        id: createdOrder.id,
        orderId: createdOrder.id,
        razorpayOrderId: createdOrder.razorpayOrderId,
        amount: createdOrder.amount,
        amountPaise: createdOrder.amount,
        currency: createdOrder.currency,
        status: createdOrder.status,
        paymentStatus: createdOrder.paymentStatus,
      },
      payment: {
        razorpayOrderId: createdOrder.razorpayOrderId,
        amount: createdOrder.amount,
        currency: createdOrder.currency,
        key: razorpayKey,
      },
      razorpayConfig: {
        key: razorpayKey,
        orderId: createdOrder.razorpayOrderId,
        amount: createdOrder.amount,
        currency: createdOrder.currency,
      },
    };
  },
};
