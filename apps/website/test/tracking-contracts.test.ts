import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const analyticsSource = readFileSync('src/app/components/AnalyticsScripts.tsx', 'utf8');
const layoutSource = readFileSync('src/app/layout.tsx', 'utf8');
const purchaseSource = readFileSync('src/utils/analytics.ts', 'utf8');

test('Meta Pixel configuration uses both environment-provided IDs', () => {
  assert.match(analyticsSource, /NEXT_PUBLIC_META_PIXEL_ID_PRIMARY/);
  assert.match(analyticsSource, /NEXT_PUBLIC_META_PIXEL_ID_SECONDARY/);
  assert.match(analyticsSource, /id="astro-meta-pixel-loader"/);
  assert.match(analyticsSource, /connect\.facebook\.net\/en_US\/fbevents\.js/);
});

test('Meta Pixel tracking is production-gated and navigation-aware', () => {
  assert.match(analyticsSource, /NEXT_PUBLIC_ENABLE_TRACKING === 'true'/);
  assert.match(analyticsSource, /NEXT_PUBLIC_APP_ENV === 'production'/);
  assert.match(analyticsSource, /trackSingle', pixelId, 'PageView'/);
  assert.match(analyticsSource, /usePathname/);
  assert.match(analyticsSource, /lastTrackedPage/);
  assert.doesNotMatch(analyticsSource, /location\.search/);
});

test('both Meta Pixel noscript fallbacks are present in the root layout', () => {
  assert.match(layoutSource, /id=667113622493855&ev=PageView&noscript=1/);
  assert.match(layoutSource, /id=4593714924182384&ev=PageView&noscript=1/);
});

test('purchase tracking remains deduplicated and emits the verified amount in INR', () => {
  assert.match(purchaseSource, /sessionStorage\.getItem\(`purchase_\$\{orderId\}`\)/);
  assert.match(purchaseSource, /trackSingle', pixelId, 'Purchase'/);
  assert.match(purchaseSource, /value: Number\(amount\)/);
  assert.match(purchaseSource, /currency: 'INR'/);
});
