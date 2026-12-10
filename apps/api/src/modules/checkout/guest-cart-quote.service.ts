import { z } from 'zod';
import { prisma } from '../../services/prisma.service';
import { config } from '../../config';
import {
  NotFoundError,
  ValidationError,
} from '../../errors/app-error';
import {
  computeCartFromItems,
  toCartView,
  MAX_CART_LINES,
  MAX_LINE_QUANTITY,
} from '../cart/cart.service';
import {
  PRODUCT_INCLUDE,
  ProductRow,
  resolveLine,
} from '../products/product-view';

export const guestCartQuoteSchema = z.object({
  items: z.array(z.object({
    productId: z.string().trim().min(1).max(300),
    variantId: z.string().trim().min(1).max(100).nullable().optional(),
    quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
  }).strict()).min(1).max(MAX_CART_LINES),
}).strict();

type QuoteInput = z.infer<typeof guestCartQuoteSchema>;

type QuoteLine = {
  id: string;
  productId: string;
  variantKey: string;
  quantity: number;
  product: ProductRow;
};

export async function quoteGuestCart(input: QuoteInput) {
  if (!config.CHECKOUT_OTP_ENABLED) {
    throw new NotFoundError();
  }

  const lines = new Map<string, QuoteLine>();
  const sourceItems = new Map<string, {
    productId: string;
    variantId: string | null;
  }>();

  for (const item of input.items) {
    const products = await prisma.product.findMany({
      where: {
        OR: [
          { id: item.productId },
          { slug: item.productId },
          { catalogId: item.productId },
        ],
        isPublished: true,
        isAvailable: true,
      },
      include: PRODUCT_INCLUDE,
      take: 2,
    });

    if (products.length !== 1) {
      throw new ValidationError('Product unavailable.');
    }

    const product = products[0];

    const resolved = resolveLine(
      product,
      item.variantId ?? null,
      { requireVariant: true },
    );

    if (!resolved) {
      throw new ValidationError('Invalid product variant.');
    }

    const variantKey = resolved.variant?.id ?? '';
    const key = JSON.stringify([product.id, variantKey]);
    const previous = lines.get(key);

    if (previous) {
      throw new ValidationError(
        'Duplicate product selection. Please review your cart.',
      );
    }

    sourceItems.set(key, {
      productId: item.productId,
      variantId: item.variantId ?? null,
    });
    const quantity = item.quantity;

    if (quantity > MAX_LINE_QUANTITY) {
      throw new ValidationError('Maximum item quantity exceeded.');
    }

    lines.set(key, {
      id: key,
      productId: product.id,
      variantKey,
      quantity,
      product,
    });
  }

  const computed = await computeCartFromItems(prisma, {
    cartId: null,
    userId: '',
    couponCode: null,
    items: Array.from(lines.values()),
  });

  const view = toCartView(computed);

  return {
    ...view,
    items: view.items.map(item => ({
      ...item,
      guestSource: sourceItems.get(
        JSON.stringify([item.product, item.variantId ?? '']),
      ),
    })),
  };
}
