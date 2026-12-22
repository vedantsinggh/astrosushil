import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../services/prisma.service';
import { config } from '../../config';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../errors/app-error';
import { assertAccountActive } from '../auth/account-status';
import {
  MAX_CART_LINES,
  MAX_LINE_QUANTITY,
  cartService,
} from '../cart/cart.service';
import {
  PRODUCT_INCLUDE,
  resolveLine,
} from '../products/product-view';

export const guestCartTransferSchema = z.object({
  transferKey: z.string().uuid(),
  expectedUserId: z.string().uuid(),
  items: z.array(z.object({
    productId: z.string().trim().min(1).max(300),
    variantId: z.string().trim().min(1).max(100).nullable().optional(),
    quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
  }).strict()).min(1).max(MAX_CART_LINES),
}).strict();

type TransferInput = z.infer<typeof guestCartTransferSchema>;

export async function transferGuestCart(
  userId: string,
  input: TransferInput,
) {
  if (!config.CHECKOUT_OTP_ENABLED) {
    throw new NotFoundError();
  }

  if (input.expectedUserId !== userId) {
    throw new AuthorizationError(
      'Customer session changed. Please verify again.',
    );
  }

  await assertAccountActive(userId, { fresh: true });

  const items = input.items.map(item => ({
    productId: item.productId,
    variantId: item.variantId ?? null,
    quantity: item.quantity,
  }));

  const payloadHash = createHash('sha256')
    .update(JSON.stringify(items))
    .digest('hex');

  for (let attempt = 0; ; attempt++) {
    try {
      const result = await prisma.$transaction(async tx => {
        const user = await tx.user.findUnique({
          where: { id: userId },
        });

        const staff = await tx.staffProfile.findUnique({
          where: { userId },
          select: { isDeleted: true },
        });

        if (!user || user.role !== 'USER' ||
            (staff && !staff.isDeleted)) {
          throw new AuthorizationError('Customer account required.');
        }

        const receipt = await tx.guestCartTransfer.findUnique({
          where: {
            userId_transferKey: {
              userId,
              transferKey: input.transferKey,
            },
          },
        });

        if (receipt) {
          if (receipt.payloadHash !== payloadHash) {
            throw new ConflictError('Cart transfer request changed.');
          }

          return { alreadyTransferred: true };
        }

        const cart = await tx.cart.upsert({
          where: { userId },
          update: {},
          create: { userId },
        });

        for (const item of items) {
          const products = await tx.product.findMany({
            where: {
              OR: [
                { id: item.productId },
                { slug: item.productId },
                { catalogId: item.productId },
              ],
              isPublished: true,
            },
            include: PRODUCT_INCLUDE,
            take: 2,
          });

          if (products.length !== 1 || !products[0].isAvailable) {
            throw new ValidationError('Product unavailable.');
          }

          const product = products[0];

          const resolved = resolveLine(
            product,
            item.variantId,
            { requireVariant: true },
          );

          if (!resolved) {
            throw new ValidationError('Invalid product variant.');
          }

          const variantKey = resolved.variant?.id ?? '';

          const existing = await tx.cartItem.findUnique({
            where: {
              cartId_productId_variantKey: {
                cartId: cart.id,
                productId: product.id,
                variantKey,
              },
            },
          });

          const quantity = (existing?.quantity ?? 0) + item.quantity;

          if (quantity > MAX_LINE_QUANTITY) {
            throw new ValidationError('Maximum item quantity exceeded.');
          }

          if (resolved.availableStock !== null &&
              quantity > resolved.availableStock) {
            throw new ValidationError('Insufficient product stock.');
          }

          if (existing) {
            await tx.cartItem.update({
              where: { id: existing.id },
              data: { quantity },
            });
          } else {
            const count = await tx.cartItem.count({
              where: { cartId: cart.id },
            });

            if (count >= MAX_CART_LINES) {
              throw new ValidationError('Maximum cart size exceeded.');
            }

            await tx.cartItem.create({
              data: {
                cartId: cart.id,
                productId: product.id,
                variantKey,
                quantity,
              },
            });
          }
        }

        await tx.guestCartTransfer.create({
          data: {
            userId,
            transferKey: input.transferKey,
            payloadHash,
          },
        });

        return { alreadyTransferred: false };
      }, {
        isolationLevel: 'Serializable',
      });

      return {
        ...result,
        cart: await cartService.get(userId),
      };
    } catch (error) {
      const code = (error as { code?: string })?.code;

      if (attempt >= 2 ||
          (code !== 'P2034' && code !== 'P2002')) {
        throw error;
      }

      await new Promise(resolve =>
        setTimeout(resolve, 50 * (attempt + 1)),
      );
    }
  }
}
