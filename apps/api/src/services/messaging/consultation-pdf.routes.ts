import type { FastifyInstance } from 'fastify';
import { prisma } from '../prisma.service';
import { verifyConsultationPdfToken } from './consultation-pdf-link';
import { generateConsultationPdf } from './consultation-pdf';

let active = 0;

export async function consultationPdfRoutes(app: FastifyInstance) {
  app.get<{
    Params: { bookingId: string };
    Querystring: { token?: string; expires?: string };
  }>('/:bookingId', {
    config: {
      rateLimit: { max: 10, timeWindow: '1 minute' },
    },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    reply.header('X-Robots-Tag', 'noindex, nofollow');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Content-Type-Options', 'nosniff');

    const { bookingId } = request.params;
    const { token, expires } = request.query;

    if (
      !/^[a-zA-Z0-9_-]{1,80}$/.test(bookingId) ||
      typeof token !== 'string' ||
      typeof expires !== 'string' ||
      !verifyConsultationPdfToken(
        bookingId, Number(expires), token
      )
    ) {
      return reply.code(403).send();
    }

    if (active >= 2) {
      return reply.header('Retry-After', '5').code(503).send();
    }

    active++;

    try {
      const booking = await prisma.consultationBooking.findUnique({
        where: { id: bookingId },
        include: {
          user: { select: { fullName: true } },
        },
      });

      if (
        !booking ||
        booking.deletedAt ||
        booking.mode !== 'MESSAGE' ||
        booking.status !== 'COMPLETED' ||
        !booking.responseText ||
        !booking.respondedAt
      ) {
        return reply.code(404).send();
      }

      const name = (
        booking.user?.fullName ||
        booking.customerName ||
        'Customer'
      ).replace(/\s+/g, ' ').trim().slice(0, 80);

      const pdf = await generateConsultationPdf(
        name || 'Customer',
        booking.responseText
      );

      return reply
        .type('application/pdf')
        .header(
          'Content-Disposition',
          'attachment; filename="Astro-Sushil-Consultation.pdf"'
        )
        .send(pdf);

    } catch {
      request.log.warn('Consultation PDF generation failed');
      return reply.code(500).send({
        message: 'PDF temporarily unavailable',
      });
    } finally {
      active--;
    }
  });
}
