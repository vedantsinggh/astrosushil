import { prisma } from '../../services/prisma.service';
import { assertAccountActive } from '../auth/account-status';
import {
  AuthorizationError,
  ConflictError,
} from '../../errors/app-error';

export async function resolveCheckoutCustomer(input: {
  channel: 'PHONE' | 'EMAIL';
  phoneNumber: string;
  email?: string;
  fullName: string;
  allowDistinctAccounts?: boolean;
  expectedPhoneUserId: string | null;
  expectedEmailUserIds: string[];
}) {
  const { channel, phoneNumber, email, fullName } = input;

  if (
    (channel !== 'PHONE' && channel !== 'EMAIL') ||
    (channel === 'PHONE' && !phoneNumber) ||
    (channel === 'EMAIL' && !email)
  ) {
    throw new AuthorizationError('Customer verification required.');
  }

  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const phoneUser = phoneNumber
          ? await tx.user.findUnique({
              where: { phoneNumber },
            })
          : null;

        const emailUsers = email
          ? await tx.user.findMany({
              where: {
                email: {
                  equals: email,
                  mode: 'insensitive',
                },
              },
              take: 2,
            })
          : [];

        if (emailUsers.length > 1) {
          throw new ConflictError(
            'Please contact support to verify your account.',
          );
        }

        const emailUser = emailUsers[0] ?? null;

        if (
          (phoneUser?.id ?? null) !== input.expectedPhoneUserId ||
          JSON.stringify(emailUsers.map(u => u.id).sort()) !==
            JSON.stringify(input.expectedEmailUserIds)
        ) {
          throw new ConflictError(
            'Account details changed. Please restart verification.',
          );
        }

        if (
          !input.allowDistinctAccounts &&
          phoneUser &&
          emailUser &&
          phoneUser.id !== emailUser.id
        ) {
          throw new ConflictError(
            'Please contact support to verify your account.',
          );
        }

        const existing = channel === 'PHONE'
          ? phoneUser
          : emailUser;

        const secondary = channel === 'PHONE'
          ? emailUser
          : phoneUser;

        if (!existing && secondary) {
          throw new ConflictError(
            'Please verify your existing account.',
          );
        }

        if (existing) {
          const staff = await tx.staffProfile.findUnique({
            where: { userId: existing.id },
            select: { isDeleted: true },
          });

          if (
            existing.role !== 'USER' ||
            (staff && !staff.isDeleted)
          ) {
            throw new AuthorizationError(
              'Customer account required.',
            );
          }

          await assertAccountActive(existing.id, {
            fresh: true,
          });

          if (
            (channel === 'PHONE' && !existing.phoneVerifiedAt) ||
            (channel === 'EMAIL' && !existing.emailVerifiedAt)
          ) {
            throw new ConflictError(
              'Please verify your existing account through account recovery.',
            );
          }

          return existing;
        }

        return tx.user.create({
          data: {
            fullName,
            role: 'USER',
            ...(channel === 'PHONE'
              ? {
                  phoneNumber,
                  phoneVerifiedAt: new Date(),
                }
              : {
                  email,
                  emailVerifiedAt: new Date(),
                }),
          },
        });
      }, {
        isolationLevel: 'Serializable',
      });
    } catch (error) {
      const code = (error as { code?: string })?.code;

      if (
        attempt >= 2 ||
        (code !== 'P2034' && code !== 'P2002')
      ) {
        throw error;
      }

      await new Promise(resolve =>
        setTimeout(resolve, 50 * (attempt + 1)),
      );
    }
  }
}
