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

  it('selects video booking confirmation template', async () => {
    const provider = createProvider();

    await provider.send({
      to: '+919876543210',
      template: 'BOOKING_CONFIRMED',
      variables: {
        'templateVariable-Username-1': 'Customer',
        'templateVariable-ServiceMode-4': 'Video',
      },
    });

    expect((post.mock.calls[0][2] as any).template.name)
      .toBe('2_booking_confirmation_videocall');
  });

  it('selects voice booking confirmation template', async () => {
    const provider = createProvider();

    await provider.send({
      to: '+919876543210',
      template: 'BOOKING_CONFIRMED',
      variables: {
        'templateVariable-Username-1': 'Customer',
        'templateVariable-ServiceMode-4': 'Audio',
      },
    });

    expect((post.mock.calls[0][2] as any).template.name)
      .toBe('1_booking_confirmation_voicecall');
  });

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
      variables: {},
    };

    expect(await provider.send(ready)).toMatchObject({ ok: true });
    expect((post.mock.calls[1][2] as any).template.name)
      .toBe('reports_generation_confirmation');

    expect(post).toHaveBeenCalledTimes(2);
  });

  it('routes message consultation booking to its approved template', async () => {
    const provider = createProvider();

    await provider.send({
      to: '+919876543210',
      template: 'BOOKING_CONFIRMED',
      variables: {
        'templateVariable-ServiceMode-4': 'Message',
      },
    });

    expect((post.mock.calls[0][2] as any).template.name)
      .toBe('chat_consultation_confirmation');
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
