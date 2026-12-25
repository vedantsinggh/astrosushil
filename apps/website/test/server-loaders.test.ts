import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCourseDetails,
  getProductDetails,
  getWebinarDetails,
  type ServerResourceResult,
} from '../lib/api/server.ts';

const originalFetch = globalThis.fetch;
const originalBase = process.env.ASTRO_API_BASE_URL;

function mockResponse(status: number, body: unknown, jsonError = false): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (jsonError) throw new Error('malformed');
      return body;
    },
  } as Response;
}

test.beforeEach(() => {
  process.env.ASTRO_API_BASE_URL = 'http://isolated-api.test/api/v1';
});

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalBase === undefined) delete process.env.ASTRO_API_BASE_URL;
  else process.env.ASTRO_API_BASE_URL = originalBase;
});

test('unwraps a successful detail envelope and preserves the endpoint contract', async () => {
  let requestedUrl = '';
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return mockResponse(200, { data: { id: 'course-1', title: 'Synthetic course' } });
  };

  const result = await getCourseDetails('vedic-basics');
  assert.deepEqual(result, { status: 'ok', data: { id: 'course-1', title: 'Synthetic course' } });
  assert.equal(requestedUrl, 'http://isolated-api.test/api/v1/courses/vedic-basics');
});

test('classifies an authoritative 404 as missing', async () => {
  globalThis.fetch = async () => mockResponse(404, { error: { code: 'NOT_FOUND' } });
  const result = await getProductDetails('missing-product');
  assert.deepEqual(result, { status: 'missing', statusCode: 404 });
});

test('classifies 5xx responses as failed rather than missing', async () => {
  globalThis.fetch = async () => mockResponse(503, { error: { code: 'UNAVAILABLE' } });
  const result = await getWebinarDetails('webinar-1');
  assert.equal(result.status, 'failed');
  assert.equal((result as Extract<ServerResourceResult<unknown>, { status: 'failed' }>).statusCode, 503);
});

test('classifies malformed JSON as a gateway failure', async () => {
  globalThis.fetch = async () => mockResponse(200, null, true);
  const result = await getCourseDetails('broken-payload');
  assert.deepEqual(result, { status: 'failed', statusCode: 502, message: 'API returned malformed JSON' });
});

test('classifies network failures as unavailable', async () => {
  globalThis.fetch = async () => {
    throw new Error('connection refused');
  };
  const result = await getProductDetails('network-failure');
  assert.deepEqual(result, { status: 'unavailable', message: 'API request could not be completed' });
});
