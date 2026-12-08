import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InteraktProvider } from '../../src/services/messaging/providers/interakt.provider';
import type { JsonHttpClient } from '../../src/services/messaging/http';
import type { WhatsAppMessage } from '../../src/services/messaging/types';

const ENV_KEYS = [
  'INTERAKT_API_KEY',
  'INTERAKT_SIGNUP_OTP_TEMPLATE',
  'INTERAKT_LOGIN_OTP_TEMPLATE',
  'INTERAKT_BOOKING_CONFIRMED_VOICE_TEMPLATE',
  'INTERAKT_BOOKING_CONFIRMED_VIDEO_TEMPLATE',
  'INTERAKT_BOOKING_UPDATED_VOICE_TEMPLATE',
  'INTERAKT_BOOKING_UPDATED_VIDEO_TEMPLATE',
  'INTERAKT_CONSULTATION_REMINDER_VOICE_TEMPLATE',
  'INTERAKT_CONSULTATION_REMINDER_VIDEO_TEMPLATE',
  'INTERAKT_CONSULTATION_RESCHEDULE_VOICE_TEMPLATE',
  'INTERAKT_CONSULTATION_RESCHEDULE_VIDEO_TEMPLATE',
  'INTERAKT_REPORT_GENERATION_TEMPLATE',
  'INTERAKT_REPORT_GENERATION_CONFIRMATION_TEMPLATE',
  'INTERAKT_CHAT_CONSULTATION_CONFIRMATION_TEMPLATE',
];

let saved: Record<string, string | undefined>;

const templateValues: Record<string, string> = {
  INTERAKT_SIGNUP_OTP_TEMPLATE: 'singup_otp',
  INTERAKT_LOGIN_OTP_TEMPLATE: 'login_otp',
  INTERAKT_BOOKING_CONFIRMED_VOICE_TEMPLATE: '1_booking_confirmation_voicecall',
  INTERAKT_BOOKING_CONFIRMED_VIDEO_TEMPLATE: '2_booking_confirmation_videocall',
  INTERAKT_BOOKING_UPDATED_VOICE_TEMPLATE: '3_booking_update_voicecall_xu',
  INTERAKT_BOOKING_UPDATED_VIDEO_TEMPLATE: '4_booking_update_videocall_73',
  INTERAKT_CONSULTATION_REMINDER_VOICE_TEMPLATE: '5_consultation_reminder',
  INTERAKT_CONSULTATION_REMINDER_VIDEO_TEMPLATE: '6_consultation_reminder_video',
  INTERAKT_CONSULTATION_RESCHEDULE_VOICE_TEMPLATE: '7_resechdule_booking_viocecall',
  INTERAKT_CONSULTATION_RESCHEDULE_VIDEO_TEMPLATE: '8_resechdule_booking_videocall',
  INTERAKT_REPORT_GENERATION_TEMPLATE: '9_reports_generation',
  INTERAKT_REPORT_GENERATION_CONFIRMATION_TEMPLATE: 'reports_generation_confirmation',
  INTERAKT_CHAT_CONSULTATION_CONFIRMATION_TEMPLATE: 'chat_consultation_confirmation',
};

let post: ReturnType<typeof vi.fn>;

function createProvider(response = { status: 200, body: { result: true, id: 'test-message-1' } }) {
  const http: JsonHttpClient = {
    get: async () => ({ status: 500, body: null }),
    post: vi.fn(async () => response),
  };

  post = http.post as ReturnType<typeof vi.fn>;
  return new InteraktProvider(http);
}

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map(k => [k, process.env[k]]));
  process.env.INTERAKT_API_KEY = 'test-secret';
  for (const [key, value] of Object.entries(templateValues)) {
    process.env[key] = value;
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  vi.restoreAllMocks();
});

describe('InteraktProvider', () => {
  it('sends one consultation PDF attachment', async () => {
    vi.stubEnv('JWT_SECRET', 'test-secret-'.repeat(4));
    vi.stubEnv('PUBLIC_API_URL', 'https://example.com');
    vi.stubEnv(
      'INTERAKT_CHAT_CONSULTATION_ANSWER_PDF_TEMPLATE',
      'chat_consultation_answer_ng'
    );

    try {
      const provider = createProvider();

      const result = await provider.send({
        to: '+919876543210',
        template: 'CHAT_CONSULTATION_ANSWER_PDF',
        variables: {
          'templateVariable-Name-1': 'Test Customer',
          bookingId: 'bk-1',
        },
      });

      expect(result).toMatchObject({ ok: true });
      expect(post).toHaveBeenCalledTimes(1);

      const payload = post.mock.calls[0][2] as any;

      expect(payload.template).toMatchObject({
        name: 'chat_consultation_answer_ng',
        languageCode: 'en',
        bodyValues: ['Test Customer'],
        fileName: 'Astro-Sushil-Consultation.pdf',
        headerValues: [
          expect.stringContaining(
            'https://example.com/api/v1/consultation-pdf/bk-1?'
          ),
        ],
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('sends message consultation answer through Interakt', async () => {
    vi.stubEnv(
      'INTERAKT_CHAT_CONSULTATION_ANSWER_TEMPLATE',
      'chat_consultation_answer'
    );

    try {
      const provider = createProvider();

      const result = await provider.send({
        to: '+919876543210',
        template: 'CHAT_CONSULTATION_ANSWER',
        variables: {
          'templateVariable-Name-1': 'Test Customer',
          'templateVariable-Answer-2': 'Your consultation response.',
        },
      });

      expect(result).toMatchObject({ ok: true });

      const payload = post.mock.calls[0][2] as any;

      expect(payload.template).toMatchObject({
        name: 'chat_consultation_answer',
        languageCode: 'en',
        bodyValues: [
          'Test Customer',
          'Your consultation response.',
        ],
      });

      expect(payload.phoneNumber).toBe('9876543210');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('sends login OTP with body and Copy Code button values', async () => {
    const provider = createProvider();

    const message: WhatsAppMessage = {
      to: '+919876543210',
      template: 'OTP',
      purpose: 'login',
      variables: { 'templateVariable-otp-2': '482913' },
    };

    const result = await provider.send(message);

    expect(result).toMatchObject({ ok: true, providerMessageId: 'test-message-1' });

    const [url, headers, payload] = post.mock.calls[0] as unknown as [
      string, Record<string, string>, Record<string, any>
    ];

    expect(url).toBe('https://api.interakt.ai/v1/public/message/');
    expect(headers.Authorization).toBe('Basic test-secret');
    expect(payload.countryCode).toBe('+91');
    expect(payload.phoneNumber).toBe('9876543210');
    expect(payload.template).toMatchObject({
      name: 'login_otp',
      languageCode: 'en',
      bodyValues: ['482913'],
      buttonValues: { '0': ['482913'] },
    });
  });

  it('selects signup OTP template', async () => {
    const provider = createProvider();

    await provider.send({
      to: '+919876543210',
      template: 'OTP',
      purpose: 'signup',
      variables: { 'templateVariable-otp-2': '123456' },
    });

    const payload = post.mock.calls[0][2] as any;
    expect(payload.template.name).toBe('singup_otp');
  });

  const bookingCases = [
    ['BOOKING_CONFIRMED', 'Video', '2_booking_confirmation_videocall', [1,2,3,4,5,6,9]],
    ['BOOKING_CONFIRMED', 'Audio', '1_booking_confirmation_voicecall', [1,2,3,4,5,6,9]],
    ['BOOKING_UPDATED', 'Audio', '3_booking_update_voicecall_xu', [1,2,3,4,5,6,9]],
    ['BOOKING_UPDATED', 'Video', '4_booking_update_videocall_73', [1,2,3,4,5,6,9]],
    ['CONSULTATION_RESCHEDULE', 'Audio', '7_resechdule_booking_viocecall', [1,2,3,4,5,6]],
    ['CONSULTATION_RESCHEDULE', 'Video', '8_resechdule_booking_videocall', [1,2,3,4,5,6]],
    ['BOOKING_CONFIRMED', 'Message', 'chat_consultation_confirmation', [1,2,3,4,6,9]],
  ] as const;

  it.each(bookingCases)(
    'maps %s %s to %s with exact variables',
    async (template, mode, name, positions) => {
      const provider = createProvider();

      const values = [
        'Customer',
        'Consultation',
        '05 Dec 2026',
        mode,
        '18:00-18:30',
        '1500',
        'Includes',
        'Call instructions',
        'https://astrosushil.com/dashboard?tab=consultations',
      ];

      const variables = Object.fromEntries(
        values.map((value, index) => [
          `templateVariable-Test-${index + 1}`, value
        ])
      );

      variables['templateVariable-ServiceMode-4'] = mode;
      delete variables['templateVariable-Test-4'];

      if (template === 'CONSULTATION_RESCHEDULE') {
        delete variables['templateVariable-Test-9'];
      }

      const result = await provider.send({
        to: '+919876543210',
        template,
        variables,
      });

      expect(result.ok).toBe(true);
      expect(post).toHaveBeenCalledTimes(1);

      const payload = post.mock.calls[0][2] as any;

      expect(payload.template).toEqual({
        name,
        languageCode: 'en',
        bodyValues: positions.map(position => values[position - 1]),
      });
    }
  );

  it('maps report purchase and report ready templates', async () => {
    const provider = createProvider();

    const report: WhatsAppMessage = {
      to: '+919876543210',
      template: 'REPORT_ORDER_CONFIRMED',
      variables: { 'templateVariable-User-Name-1': 'Customer' },
    };

    expect((await provider.send(report)).ok).toBe(true);
    expect((post.mock.calls[0][2] as any).template.name)
      .toBe('9_reports_generation');

    const ready: WhatsAppMessage = {
      to: '+919876543210',
      template: 'REPORT_READY',
      variables: {
        'templateVariable-ReportName-1': 'Kundali Report',
        'templateVariable-Reportlink-2': 'https://example.com/report.pdf',
        'templateVariable-Invoicelink-3': 'https://astrosushil.com/dashboard?tab=reports',
      },
    };

    expect(await provider.send(ready)).toMatchObject({ ok: true });
    expect((post.mock.calls[1][2] as any).template.name)
      .toBe('reports_generation_confirmation');

    expect(post).toHaveBeenCalledTimes(2);
  });

  it('does not send when API key is missing', async () => {
    delete process.env.INTERAKT_API_KEY;

    const provider = createProvider();

    const result = await provider.send({
      to: '+919876543210',
      template: 'OTP',
      purpose: 'login',
      variables: { 'templateVariable-otp-2': '123456' },
    });

    expect(result).toMatchObject({ ok: false, code: 'PROVIDER_NOT_CONFIGURED' });
    expect(post).not.toHaveBeenCalled();
  });

  it('does not retry a provider rejection', async () => {
    const provider = createProvider({
      status: 400,
      body: { result: false },
    });

    const result = await provider.send({
      to: '+919876543210',
      template: 'OTP',
      purpose: 'login',
      variables: { 'templateVariable-otp-2': '123456' },
    });

    expect(result).toMatchObject({ ok: false, code: 'PROVIDER_REJECTED', retryable: false });
  });
});


describe('Product order mapping', () => {
  const variables = {
    'templateVariable-Username-1': 'Test Customer',
    'templateVariable-OrderID-2': 'TEST-001',
    'templateVariable-ProductorServiceName-3': 'Test Product',
    'templateVariable-OrderStatus-4': 'Confirmed',
    'templateVariable-Invoicelink-5': 'https://astrosushil.com/dashboard?tab=orders',
  };

  it.each(['ORDER', 'DIGITAL_ORDER'] as const)(
    'maps %s with the correct template and variables',
    async (template) => {
      vi.stubEnv('INTERAKT_ORDER_UPDATE_TEMPLATE', '11_orderupdate_status');
      vi.stubEnv('INTERAKT_DIGITAL_ORDER_TEMPLATE', '12_digital_order_update');

      try {
        const provider = createProvider();
        const digital = template === 'DIGITAL_ORDER';
        const downloadLink = 'https://example.com/download';

        const result = await provider.send({
          to: '+919876543210',
          template,
          variables: {
            ...variables,
            ...(digital ? {
              'templateVariable-Downloadlink-6': downloadLink
            } : {}),
          },
        });

        expect(result.ok).toBe(true);
        expect(post).toHaveBeenCalledTimes(1);
        expect((post.mock.calls[0][2] as any).template).toEqual({
          name: digital ? '12_digital_order_update' : '11_orderupdate_status',
          languageCode: 'en',
          bodyValues: digital
            ? [...Object.values(variables), downloadLink]
            : Object.values(variables),
        });
      } finally {
        vi.unstubAllEnvs();
      }
    }
  );

  it('rejects missing invoice variable without sending', async () => {
    vi.stubEnv('INTERAKT_ORDER_UPDATE_TEMPLATE', '11_orderupdate_status');
    try {
      const provider = createProvider();
      const incomplete: Record<string, string> = { ...variables };
      delete incomplete['templateVariable-Invoicelink-5'];

      const result = await provider.send({
        to: '+919876543210',
        template: 'ORDER',
        variables: incomplete,
      });

      expect(result).toMatchObject({
        ok: false,
        code: 'INVALID_TEMPLATE_VALUES',
      });
      expect(post).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
