import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { fetchHttpClient, httpFailureCode } from '../http';
import type { JsonHttpClient } from '../http';
import { interaktConfig } from '../interakt.config';
import { createConsultationPdfLink } from '../consultation-pdf-link';
import type { WhatsAppMessage, WhatsAppProvider, SendResult } from '../types';

type TemplateKey =
  keyof ReturnType<typeof interaktConfig>['templates'];

const TEMPLATE_MAP: Record<string, TemplateKey> = {
  ORDER_UPDATE: 'ORDER_UPDATE',
  DIGITAL_ORDER: 'DIGITAL_ORDER',
  SIGNUP_OTP: 'SIGNUP_OTP',
  LOGIN_OTP: 'LOGIN_OTP',
  BOOKING_CONFIRMED_VOICE: 'BOOKING_CONFIRMED_VOICE',
  BOOKING_CONFIRMED_VIDEO: 'BOOKING_CONFIRMED_VIDEO',
  BOOKING_UPDATED_VOICE: 'BOOKING_UPDATED_VOICE',
  BOOKING_UPDATED_VIDEO: 'BOOKING_UPDATED_VIDEO',
  CONSULTATION_REMINDER_VOICE: 'CONSULTATION_REMINDER_VOICE',
  CONSULTATION_REMINDER_VIDEO: 'CONSULTATION_REMINDER_VIDEO',
  CONSULTATION_RESCHEDULE_VOICE: 'CONSULTATION_RESCHEDULE_VOICE',
  CONSULTATION_RESCHEDULE_VIDEO: 'CONSULTATION_RESCHEDULE_VIDEO',
  REPORT_ORDER_CONFIRMED: 'REPORT_GENERATION',
  REPORT_READY: 'REPORT_GENERATION_CONFIRMATION',
  CHAT_CONSULTATION_CONFIRMATION: 'CHAT_CONSULTATION_CONFIRMATION',
  CHAT_CONSULTATION_ANSWER: 'CHAT_CONSULTATION_ANSWER',
  CHAT_CONSULTATION_ANSWER_PDF: 'CHAT_CONSULTATION_ANSWER_PDF',
};

const failure = (
  code: string,
  retryable = false
): SendResult => ({ ok: false, code, retryable });

function orderedValues(variables: Record<string, string>): string[] {
  return Object.entries(variables)
    .sort((a, b) => {
      const getIndex = (key: string) =>
        Number(key.match(/-(\d+)$/)?.[1] || 0);
      return getIndex(a[0]) - getIndex(b[0]);
    })
    .map(([, value]) => value);
}

function selectTemplate(message: WhatsAppMessage) {
  if (message.template === 'CHAT_CONSULTATION_ANSWER_PDF') {
    return 'CHAT_CONSULTATION_ANSWER_PDF';
  }
  if (message.template === 'CHAT_CONSULTATION_ANSWER') {
    return 'CHAT_CONSULTATION_ANSWER';
  }
  if (message.template === 'DIGITAL_ORDER') {
    return 'DIGITAL_ORDER';
  }

  if (message.template === 'ORDER') {
    return 'ORDER_UPDATE';
  }

  if (message.template === 'OTP') {
    if (message.purpose === 'signup') return 'SIGNUP_OTP';
    if (message.purpose === 'login') return 'LOGIN_OTP';
    return null;
  }

  if (message.template === 'REPORT_READY') {
    return 'REPORT_READY';
  }

  if (message.template === 'BOOKING_CONFIRMED') {
    const mode = message.mode ||
      Object.entries(message.variables)
        .find(([key]) => key.includes('ServiceMode'))?.[1] || '';

    if (mode.toLowerCase().includes('message')) {
      return 'CHAT_CONSULTATION_CONFIRMATION';
    }
  }

  if (
    message.template === 'BOOKING_CONFIRMED' ||
    message.template === 'BOOKING_UPDATED' ||
    message.template === 'CONSULTATION_REMINDER' ||
    message.template === 'CONSULTATION_RESCHEDULE'
  ) {
    const mode = message.mode || Object.entries(message.variables)
      .find(([key]) => key.includes('ServiceMode'))?.[1]
      || Object.entries(message.variables)
        .find(([key]) => key.toLowerCase().includes('mode'))?.[1]
      || '';

    const normalizedMode = mode.trim().toLowerCase();

    if (!['video', 'audio', 'voice'].includes(normalizedMode)) {
      return null;
    }

    const suffix = normalizedMode === 'video' ? 'VIDEO' : 'VOICE';

    const prefix = {
      BOOKING_CONFIRMED: 'BOOKING_CONFIRMED',
      BOOKING_UPDATED: 'BOOKING_UPDATED',
      CONSULTATION_REMINDER: 'CONSULTATION_REMINDER',
      CONSULTATION_RESCHEDULE: 'CONSULTATION_RESCHEDULE',
    }[message.template];

    return `${prefix}_${suffix}`;
  }

  if (message.template === 'REPORT_ORDER_CONFIRMED') {
    return 'REPORT_ORDER_CONFIRMED';
  }

  return null;
}

export class InteraktProvider implements WhatsAppProvider {
  readonly name = 'interakt';

  constructor(
    private readonly http: JsonHttpClient = fetchHttpClient
  ) {}

  async send(message: WhatsAppMessage): Promise<SendResult> {
    const config = interaktConfig();

    if (!config.apiKey) {
      return failure('PROVIDER_NOT_CONFIGURED');
    }

    const selected = selectTemplate(message);

    if (!selected) {
      return failure('TEMPLATE_MAPPING_NOT_AVAILABLE');
    }

    const templateKey = TEMPLATE_MAP[selected];

    if (!templateKey) {
      return failure('TEMPLATE_MAPPING_NOT_AVAILABLE');
    }

    const templateName = config.templates[templateKey];

    if (!templateName) {
      return failure('TEMPLATE_NOT_CONFIGURED');
    }

    const phone = parsePhoneNumberFromString(message.to);

    if (!phone?.isValid()) {
      return failure('INVALID_RECIPIENT');
    }

    const values = orderedValues(message.variables);
    let bodyValues = values;

    switch (selected) {
      case 'CHAT_CONSULTATION_ANSWER_PDF':
        bodyValues = [
          message.variables['templateVariable-Name-1'],
        ];
        break;

      case 'DIGITAL_ORDER':
        bodyValues = [
          message.variables['templateVariable-Username-1'],
          message.variables['templateVariable-OrderID-2'],
          message.variables['templateVariable-ProductorServiceName-3'],
          message.variables['templateVariable-OrderStatus-4'],
          message.variables['templateVariable-Invoicelink-5'],
          message.variables['templateVariable-Downloadlink-6'],
        ];
        break;

      case 'ORDER_UPDATE':
        bodyValues = [
          message.variables['templateVariable-Username-1'],
          message.variables['templateVariable-OrderID-2'],
          message.variables['templateVariable-ProductorServiceName-3'],
          message.variables['templateVariable-OrderStatus-4'],
          message.variables['templateVariable-Invoicelink-5'],
        ];
        break;

      case 'BOOKING_CONFIRMED_VOICE':
      case 'BOOKING_CONFIRMED_VIDEO':
      case 'BOOKING_UPDATED_VOICE':
      case 'BOOKING_UPDATED_VIDEO':
        bodyValues = [
          ...values.slice(0, 6),
          values[8],
        ];
        break;

      case 'CONSULTATION_RESCHEDULE_VOICE':
      case 'CONSULTATION_RESCHEDULE_VIDEO':
        bodyValues = values.slice(0, 6);
        break;

      case 'CHAT_CONSULTATION_CONFIRMATION':
        bodyValues = [
          ...values.slice(0, 4),
          values[5],
          values[8],
        ];
        break;
    }

    if (bodyValues.some(value =>
      typeof value !== 'string' || !value.trim()
    )) {
      return failure('INVALID_TEMPLATE_VALUES');
    }

    const template: Record<string, unknown> = {
      name: templateName,
      languageCode: config.languageCode,
      bodyValues,
    };

    if (selected === 'CHAT_CONSULTATION_ANSWER_PDF') {
      const bookingId = message.variables.bookingId;

      if (!bookingId || !/^[a-zA-Z0-9_-]{1,80}$/.test(bookingId)) {
        return failure('INVALID_BOOKING_ID');
      }

      try {
        template.headerValues = [
          createConsultationPdfLink(bookingId),
        ];
        template.fileName = 'Astro-Sushil-Consultation.pdf';
      } catch {
        return failure('PDF_LINK_UNAVAILABLE');
      }
    }

    // Interakt authentication templates require the same OTP
    // in both the body and Copy Code button.
    if (message.template === 'OTP') {
      const otp = message.variables['templateVariable-otp-2'];

      if (!otp || otp.length > 15) {
        return failure('INVALID_OTP_TEMPLATE_VALUE');
      }

      template.buttonValues = { '0': [otp] };
    }

    try {
      const response = await this.http.post(
        config.url,
        { Authorization: `Basic ${config.apiKey}` },
        {
          countryCode: `+${phone.countryCallingCode}`,
          phoneNumber: phone.nationalNumber,
          type: 'Template',
          template,
        },
        10000
      );

      if (response.status === 429 || response.status >= 500) {
        return failure('PROVIDER_HTTP_ERROR', true);
      }

      if (response.status < 200 || response.status >= 300) {
        return failure('PROVIDER_REJECTED');
      }

      const body = response.body as Record<string, unknown> | null;

      if (!body || body.result !== true) {
        return failure('PROVIDER_REJECTED');
      }

      return {
        ok: true,
        providerMessageId:
          typeof body.id === 'string' ? body.id : undefined,
      };
    } catch (error) {
      return failure(httpFailureCode(error), true);
    }
  }
}
