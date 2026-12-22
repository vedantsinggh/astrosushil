import { z } from 'zod';
import { prisma } from '../../services/prisma.service';
import { config } from '../../config';
import {
  AuthorizationError,
  NotFoundError,
} from '../../errors/app-error';
import { assertAccountActive } from '../auth/account-status';

export const guestAddressSchema = z.object({
  expectedUserId: z.string().uuid(),
  fullName: z.string().trim().min(2).max(150),
  phoneNumber: z.string().trim().regex(/^\\+?[1-9]\\d{6,14}$/),
  addressLine1: z.string().trim().min(5).max(500),
  addressLine2: z.string().trim().max(500).optional(),
  city: z.string().trim().min(2).max(150),
  state: z.string().trim().min(2).max(150),
  postalCode: z.string().regex(/^\\d{6}$/),
  type: z.enum(['home', 'work', 'other']),
}).strict();

type GuestAddressInput = z.infer<typeof guestAddressSchema>;

export async function saveGuestAddress(
  userId: string,
  input: GuestAddressInput,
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

  const address = {
    userId,
    fullName: input.fullName,
    phoneNumber: input.phoneNumber,
    addressLine1: input.addressLine1,
    addressLine2: input.addressLine2 || null,
    city: input.city,
    state: input.state,
    postalCode: input.postalCode,
    country: 'India',
    countryCode: 'IN',
    type: input.type === 'home'
      ? 'HOME' as const
      : input.type === 'work'
        ? 'WORK' as const
        : 'OTHER' as const,
  };

  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        const existing = await tx.shippingAddress.findFirst({
          where: address,
          orderBy: { createdAt: 'asc' },
        });

        if (existing) return existing;

        const count = await tx.shippingAddress.count({
          where: { userId },
        });

        return tx.shippingAddress.create({
          data: {
            ...address,
            isDefault: count === 0,
          },
        });
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      const code = (error as { code?: string }).code;

      if (
        attempt < 2 &&
        (code === 'P2034' || code === 'P2002')
      ) {
        continue;
      }

      throw error;
    }
  }
}
