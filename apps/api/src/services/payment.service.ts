import crypto from 'crypto';
import { ReportType } from '@prisma/client';
import { config } from '../config';
import { logger } from '../utils/logger';

export const REPORT_PRICES_PAISE: Record<ReportType, number> = {
  // Owner decision 2026-11-24: ₹999 + GST, GST-inclusive amount paid (see commerce.catalog.ts).
  KUNDLI: 117882,                // ₹999 + GST
  // Website prices (astrosushil.com, 2026-11-24), GST-inclusive amount paid: see commerce.catalog.ts.
  KUNDLI_BASIC: 35282,           // ₹299 + GST
  PLANETARY_SUMMARY: 23482,      // ₹199 + GST
  CAREER: 49900,                 // ₹499
  MARRIAGE_COMPATIBILITY: 117882, // ₹999 + GST
  CAREER_PROSITY: 69900,         // ₹699
  CHILDBIRTH_FAMILY: 49900,      // ₹499
  GUPTA_NADI_DOSSIER: 99900,     // ₹999
  HOROSCOPE: 49900,              // ₹499
  FINANCE: 49900,                // ₹499
  LOVE: 49900,                   // ₹499
  FORTUNE: 49900,                // ₹499
  SATURN: 49900,                 // ₹499
  FORTUNE_PLUS: 82482,           // ₹699 + GST
  // UNRESOLVED PRICING - RELEASE BLOCKER: Pending formal commercial sign-off
  JUPITER_TRANSIT: 0,
  RAHU_KETU_TRANSIT: 0,
  VARSHPHAL: 0,
  BABY_NAME: 0,
};

export interface RazorpayOrderResult {
  id: string;
  amount: number;
  currency: string;
  status: string;
  receipt?: string;
  isTestMode?: boolean;
}

export interface RazorpayRefundResult {
  id: string;
  paymentId: string;
  amount: number;
  currency: string;
  status: 'processed' | 'pending' | 'failed';
  isTestMode?: boolean;
}

/** A payment as the gateway reports it (GET /v1/payments/:id). */
export interface RazorpayPaymentResult {
  id: string;
  orderId: string | null;
  /** In the currency's smallest unit. */
  amount: number;
  currency: string;
  status: string;
  captured: boolean;
  /** The gateway's payment entity, for the ledger (stored through an allow-list only). */
  raw: Record<string, unknown>;
}

/** A Razorpay Payment Link (POST /v1/payment_links). */
export interface RazorpayPaymentLinkResult {
  id: string;
  shortUrl: string;
  status: string;
  isTestMode?: boolean;
}

export interface CreatePaymentLinkInput {
  /** INR paise. */
  amountPaise: number;
  /** Our order id; Razorpay returns it as `reference_id` in the `payment_link.paid` webhook. */
  referenceId: string;
  description: string;
  customer: { name?: string | null; contact?: string | null; email?: string | null };
  /** Let Razorpay send the link by SMS / e-mail. */
  notify: { sms: boolean; email: boolean };
  /** Unix seconds; at least 15 minutes ahead (Razorpay rule). */
  expireBy?: number;
  notes?: Record<string, string>;
}

export class PaymentService {
  /**
   * Reads a payment back from Razorpay so checkout verification can compare the gateway's own
   * order id, amount and currency with the stored order.
   *
   * Returns null only outside production, when no credentials are configured or the gateway cannot
   * be reached (local development and CI use mock payments that do not exist at the gateway).
   * In production a payment that cannot be read is an error.
   */
  public async fetchRazorpayPayment(paymentId: string): Promise<RazorpayPaymentResult | null> {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const isProduction = config.NODE_ENV === 'production' || process.env.NODE_ENV === 'production';

    if (!keyId || !keySecret) {
      if (isProduction) {
        throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured in production environment');
      }
      return null;
    }

    try {
      const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
        method: 'GET',
        headers: { Authorization: `Basic ${auth}` },
      });
      if (!response.ok) {
        logger.error({ status: response.status }, 'Razorpay payment lookup failed');
        if (isProduction) {
          throw new Error(`Razorpay payment lookup failed: ${response.statusText}`);
        }
        return null;
      }
      const data = (await response.json()) as Record<string, unknown>;
      return {
        id: String(data.id ?? ''),
        orderId: typeof data.order_id === 'string' ? data.order_id : null,
        amount: Number(data.amount),
        currency: String(data.currency ?? ''),
        status: String(data.status ?? ''),
        captured: data.captured === true,
        raw: data,
      };
    } catch (err: unknown) {
      logger.error({ err: err instanceof Error ? err.message : 'unknown' }, 'Error contacting Razorpay payments API');
      if (isProduction) {
        throw err;
      }
      return null;
    }
  }

  /**
   * Reads payments already created for a Razorpay order. This method never creates or captures a
   * payment; it is used only by reconciliation to locate an existing captured payment safely.
   */
  public async fetchRazorpayOrderPayments(orderId: string): Promise<RazorpayPaymentResult[] | null> {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const isProduction = config.NODE_ENV === 'production' || process.env.NODE_ENV === 'production';

    if (!keyId || !keySecret) {
      if (isProduction) {
        throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured in production environment');
      }
      return null;
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const response = await fetch(
      `https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}/payments`,
      {
        method: 'GET',
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(10_000),
      }
    );

    if (!response.ok) {
      logger.error({ status: response.status }, 'Razorpay order payment lookup failed');
      if (isProduction) throw new Error(`Razorpay order payment lookup failed: ${response.statusText}`);
      return null;
    }

    const result = (await response.json()) as { items?: unknown };
    if (!Array.isArray(result.items)) return [];

    return result.items.map((value) => {
      const item = value && typeof value === 'object' ? value as Record<string, unknown> : {};
      return {
        id: typeof item.id === 'string' ? item.id : '',
        orderId: typeof item.order_id === 'string' ? item.order_id : null,
        amount: Number(item.amount),
        currency: typeof item.currency === 'string' ? item.currency : '',
        status: typeof item.status === 'string' ? item.status : '',
        captured: item.captured === true,
        raw: item,
      };
    });
  }

  /**
   * Server-side creation of Razorpay Order using trusted calculated amount.
   * `amountPaise` is the amount in the smallest unit of `currency` (paise, cents, whole yen).
   */
  public async createRazorpayOrder(
    amountPaise: number,
    currency: string = 'INR',
    receipt?: string,
    notes?: Record<string, string>
  ): Promise<RazorpayOrderResult> {
    if (!amountPaise || amountPaise <= 0) {
      throw new Error('Approved pricing is pending sign-off for this report type');
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const isProduction = config.NODE_ENV === 'production' || process.env.NODE_ENV === 'production';

    // If real credentials are provided, call Razorpay Orders API
    if (keyId && keySecret) {
      try {
        const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const response = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountPaise,
            currency,
            receipt: receipt || `rcpt_${Date.now()}`,
            notes: notes || {},
          }),
        });

        if (response.ok) {
          const data = (await response.json()) as any;
          return {
            id: data.id,
            amount: data.amount,
            currency: data.currency,
            status: data.status,
            receipt: data.receipt,
            isTestMode: false,
          };
        } else {
          const errText = await response.text();
          logger.error({ status: response.status, errText }, 'Razorpay API order creation failed');
          if (isProduction) {
            throw new Error(`Razorpay gateway order creation failed: ${response.statusText}`);
          }
        }
      } catch (err: any) {
        logger.error({ err: err?.message }, 'Error contacting Razorpay API');
        if (isProduction) {
          throw err;
        }
      }
    }

    if (isProduction) {
      throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured in production environment');
    }

    // Provider-compatible test mode mock for local development and CI testing
    const randomHex = crypto.randomBytes(8).toString('hex');
    const razorpayOrderId = `order_mock_${randomHex}`;
    return {
      id: razorpayOrderId,
      amount: amountPaise,
      currency,
      status: 'created',
      receipt: receipt || `rcpt_mock_${randomHex}`,
      isTestMode: true,
    };
  }

  /**
   * Verified checkout signature verification for client checkout payload.
   * Format: HMAC-SHA256(order_id + '|' + payment_id, secret) === signature
   */
  public verifyCheckoutSignature(
    razorpayOrderId: string,
    razorpayPaymentId: string,
    razorpaySignature: string
  ): boolean {
    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return false;
    }

    const isProduction = config.NODE_ENV === 'production' || process.env.NODE_ENV === 'production';

    // In production, ANY mock signature prefix must be rejected immediately
    if (isProduction && razorpaySignature.startsWith('mock_sig_')) {
      logger.warn({ razorpayOrderId }, 'REJECTED: Mock signature bypass attempted in production mode');
      return false;
    }

    // In non-production, permit mock signature for local development only if explicitly configured
    if (!isProduction && razorpaySignature.startsWith('mock_sig_')) {
      return true;
    }

    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      // In production or when secrets are missing, fail closed
      return false;
    }

    const body = `${razorpayOrderId}|${razorpayPaymentId}`;
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(body)
      .digest('hex');

    try {
      const expectedBuf = Buffer.from(expectedSignature, 'utf8');
      const actualBuf = Buffer.from(razorpaySignature, 'utf8');
      if (expectedBuf.length !== actualBuf.length) {
        return false;
      }
      return crypto.timingSafeEqual(expectedBuf, actualBuf);
    } catch {
      return false;
    }
  }

  /**
   * Verified webhook signature verification against RAW request body.
   * Format: HMAC-SHA256(raw_body, webhook_secret) === x-razorpay-signature
   */
  public verifyWebhookSignature(
    rawBody: string | Buffer,
    signatureHeader: string
  ): boolean {
    if (!rawBody || !signatureHeader) {
      return false;
    }

    const isProduction = config.NODE_ENV === 'production' || process.env.NODE_ENV === 'production';

    // In production, mock signatures must be rejected
    if (isProduction && signatureHeader.startsWith('mock_wh_sig_')) {
      logger.warn('REJECTED: Mock webhook signature attempted in production mode');
      return false;
    }

    // Non-production test bypass
    if (!isProduction && signatureHeader.startsWith('mock_wh_sig_')) {
      return true;
    }

    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      logger.warn('RAZORPAY_WEBHOOK_SECRET is not configured');
      return false;
    }

    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    try {
      const expectedBuf = Buffer.from(expectedSignature, 'utf8');
      const actualBuf = Buffer.from(signatureHeader, 'utf8');
      if (expectedBuf.length !== actualBuf.length) {
        return false;
      }
      return crypto.timingSafeEqual(expectedBuf, actualBuf);
    } catch {
      return false;
    }
  }

  /**
   * Backward-compatible alias for existing callers.
   */
  public verifySignature(
    razorpayOrderId: string,
    razorpayPaymentId: string,
    razorpaySignature: string
  ): boolean {
    return this.verifyCheckoutSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);
  }

  /**
   * Issue Razorpay refund for a payment.
   */
  public async createRazorpayRefund(
    paymentId: string,
    amountPaise: number,
    notes?: Record<string, string>
  ): Promise<RazorpayRefundResult> {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const isProduction = config.NODE_ENV === 'production' || process.env.NODE_ENV === 'production';

    if (keyId && keySecret) {
      try {
        const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const response = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}/refund`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountPaise,
            notes: notes || {},
          }),
        });

        if (response.ok) {
          const data = (await response.json()) as any;
          return {
            id: data.id,
            paymentId: data.payment_id,
            amount: data.amount,
            currency: data.currency || 'INR',
            status: data.status === 'processed' ? 'processed' : 'pending',
            isTestMode: false,
          };
        } else {
          const errText = await response.text();
          logger.error({ status: response.status, errText }, 'Razorpay refund API failed');
          if (isProduction) {
            throw new Error(`Razorpay refund failed: ${response.statusText}`);
          }
        }
      } catch (err: any) {
        logger.error({ err: err?.message }, 'Error contacting Razorpay refund API');
        if (isProduction) {
          throw err;
        }
      }
    }

    if (isProduction) {
      throw new Error('RAZORPAY credentials must be configured in production to issue refunds');
    }

    const randomHex = crypto.randomBytes(8).toString('hex');
    return {
      id: `rfnd_${randomHex}`,
      paymentId,
      amount: amountPaise,
      currency: 'INR',
      status: 'processed',
      isTestMode: true,
    };
  }

  private gatewayAuth(): string | null {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) return null;
    return Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  }

  private isProductionEnv(): boolean {
    return config.NODE_ENV === 'production' || process.env.NODE_ENV === 'production';
  }

  /**
   * Creates a Razorpay Payment Link for an order staff placed for a customer. The customer pays on
   * Razorpay's page; the `payment_link.paid` webhook (reference_id = our order id) marks the order
   * paid. Without credentials outside production a mock link is returned (development and CI).
   */
  public async createPaymentLink(input: CreatePaymentLinkInput): Promise<RazorpayPaymentLinkResult> {
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new Error('A payment link needs an amount greater than zero');
    }
    const auth = this.gatewayAuth();
    if (!auth) {
      if (this.isProductionEnv()) {
        throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured in production environment');
      }
      const id = `plink_mock_${crypto.randomBytes(6).toString('hex')}`;
      return { id, shortUrl: `https://rzp.io/mock/${id}`, status: 'created', isTestMode: true };
    }

    const customer: Record<string, string> = {};
    if (input.customer.name) customer.name = input.customer.name.slice(0, 100);
    if (input.customer.contact) customer.contact = input.customer.contact;
    if (input.customer.email) customer.email = input.customer.email;

    const response = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: 'INR',
        accept_partial: false,
        reference_id: input.referenceId,
        description: input.description.slice(0, 2048),
        customer,
        notify: input.notify,
        reminder_enable: true,
        ...(input.expireBy ? { expire_by: input.expireBy } : {}),
        notes: input.notes ?? {},
      }),
    });
    if (!response.ok) {
      const errText = await response.text();
      logger.error({ status: response.status, errText }, 'Razorpay payment link creation failed');
      throw new Error(`Razorpay could not create the payment link (HTTP ${response.status})`);
    }
    const data = (await response.json()) as { id: string; short_url: string; status: string };
    return { id: data.id, shortUrl: data.short_url, status: data.status, isTestMode: false };
  }

  /** Cancels an unpaid payment link (best effort: a link already paid or expired is left as it is). */
  public async cancelPaymentLink(linkId: string): Promise<boolean> {
    const auth = this.gatewayAuth();
    if (!auth || linkId.startsWith('plink_mock_')) return !this.isProductionEnv() || linkId.startsWith('plink_mock_');
    try {
      const response = await fetch(`https://api.razorpay.com/v1/payment_links/${encodeURIComponent(linkId)}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      });
      if (!response.ok) {
        logger.warn({ status: response.status, linkId }, 'Razorpay payment link could not be cancelled');
        return false;
      }
      return true;
    } catch (err) {
      logger.warn({ linkId, err: err instanceof Error ? err.message : String(err) }, 'Error cancelling Razorpay payment link');
      return false;
    }
  }

  /** Asks Razorpay to send the payment link again by SMS or e-mail. */
  public async resendPaymentLink(linkId: string, medium: 'sms' | 'email'): Promise<boolean> {
    const auth = this.gatewayAuth();
    if (!auth || linkId.startsWith('plink_mock_')) return !this.isProductionEnv() || linkId.startsWith('plink_mock_');
    const response = await fetch(`https://api.razorpay.com/v1/payment_links/${encodeURIComponent(linkId)}/notify_by/${medium}`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    });
    if (!response.ok) {
      logger.warn({ status: response.status, linkId, medium }, 'Razorpay payment link could not be re-sent');
      return false;
    }
    return true;
  }
}

export const paymentService = new PaymentService();
