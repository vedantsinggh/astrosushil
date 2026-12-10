import { prisma } from '../../services/prisma.service';
import {
  ConflictError,
  ValidationError,
} from '../../errors/app-error';

export async function resolveAutomaticCheckoutContact(input: {
  phoneNumber: string;
  email: string;
}) {
  const { phoneNumber, email } = input;

  if (!phoneNumber && !email) {
    throw new ValidationError(
      'Enter your email or mobile number.',
    );
  }

  const [phoneUser, emailUsers] = await Promise.all([
    phoneNumber
      ? prisma.user.findUnique({
          where: { phoneNumber },
        })
      : Promise.resolve(null),

    email
      ? prisma.user.findMany({
          where: {
            email: {
              equals: email,
              mode: 'insensitive',
            },
          },
          take: 2,
        })
      : Promise.resolve([]),
  ]);

  if (emailUsers.length > 1) {
    throw new ConflictError(
      'Please contact support to verify your account.',
    );
  }

  const emailUser = emailUsers[0] ?? null;

  if (
    phoneUser &&
    emailUser &&
    phoneUser.id !== emailUser.id
  ) {
    throw new ConflictError(
      'Please contact support to verify your account.',
    );
  }

  const existing = phoneUser ?? emailUser;

  if (existing) {
    const allowPhone = Boolean(
      phoneUser &&
      phoneUser.id === existing.id &&
      phoneUser.phoneVerifiedAt
    );

    const allowEmail = Boolean(
      emailUser &&
      emailUser.id === existing.id &&
      emailUser.emailVerifiedAt
    );

    if (!allowPhone && !allowEmail) {
      throw new ConflictError(
        'Please verify your existing account through account recovery.',
      );
    }

    return {
      channel: allowEmail ? 'EMAIL' as const : 'PHONE' as const,
      allowPhone,
      allowEmail,
      existingCustomerId: existing.id,
    };
  }

  return {
    channel: email ? 'EMAIL' as const : 'PHONE' as const,
    allowPhone: Boolean(phoneNumber),
    allowEmail: Boolean(email),
    existingCustomerId: null,
  };
}
