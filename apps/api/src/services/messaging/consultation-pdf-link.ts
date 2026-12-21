import { createHmac, timingSafeEqual } from 'node:crypto';

const TTL = 24 * 60 * 60 * 1000;

function sign(bookingId: string, expires: number): string {
  const secret = process.env.JWT_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error('PDF signing secret unavailable');
  }

  return createHmac('sha256', secret)
    .update(`consultation-pdf:v1:${bookingId}:${expires}`)
    .digest('hex');
}

export function createConsultationPdfLink(
  bookingId: string
): string {
  const base = process.env.PUBLIC_API_URL;

  if (!base || !base.startsWith('https://')) {
    throw new Error('Secure PUBLIC_API_URL unavailable');
  }

  const expires = Date.now() + TTL;
  const token = sign(bookingId, expires);

  return `${base.replace(/\/+$/, '')}/api/v1/consultation-pdf/${encodeURIComponent(bookingId)}?expires=${expires}&token=${token}`;
}

export function verifyConsultationPdfToken(
  bookingId: string,
  expires: number,
  token: string
): boolean {
  if (
    !Number.isSafeInteger(expires) ||
    expires <= Date.now() ||
    expires > Date.now() + TTL ||
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return false;
  }

  const expected = sign(bookingId, expires);

  return timingSafeEqual(
    Buffer.from(token, 'hex'),
    Buffer.from(expected, 'hex')
  );
}
