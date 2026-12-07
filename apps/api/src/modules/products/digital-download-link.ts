import { createHmac, timingSafeEqual } from 'node:crypto';

function sign(orderId: string, userId: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('Download signing secret is unavailable');
  }

  return createHmac('sha256', secret)
    .update(`digital-download:v1:${orderId}:${userId}`)
    .digest('hex');
}

export function createDigitalDownloadLink(
  orderId: string,
  userId: string
): string {
  const base = process.env.PUBLIC_API_URL;

  if (!base) {
    throw new Error('PUBLIC_API_URL is unavailable');
  }

  const token = sign(orderId, userId);

  return `${base.replace(/\/+$/, '')}/api/v1/digital-download/${orderId}?token=${token}`;
}

export function verifyDigitalDownloadToken(
  orderId: string,
  userId: string,
  token: string
): boolean {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;

  const expected = sign(orderId, userId);

  return timingSafeEqual(
    Buffer.from(token, 'hex'),
    Buffer.from(expected, 'hex')
  );
}
