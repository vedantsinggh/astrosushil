import { expect, test, type Page } from '@playwright/test';

type PixelCall = [string, ...unknown[]];

async function interceptTrackers(page: Page): Promise<string[]> {
  const externalTrackerRequests: string[] = [];
  const trackerHosts = [
    'https://connect.facebook.net/**',
    'https://www.googletagmanager.com/**',
    'https://www.clarity.ms/**',
  ];

  for (const host of trackerHosts) {
    await page.route(host, async (route) => {
      externalTrackerRequests.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: '',
      });
    });
  }

  return externalTrackerRequests;
}

async function getPixelCalls(page: Page): Promise<PixelCall[]> {
  return page.evaluate(() => {
    const tracker = (window as Window & { fbq?: { q?: PixelCall[] } }).fbq;
    return (tracker?.q ?? []).map((call) => {
      if (Array.isArray(call)) {
        return call;
      }

      return Object.keys(call)
        .sort((left, right) => Number(left) - Number(right))
        .map((key) => call[Number(key)]);
    });
  });
}

test('both Meta Pixels track initial, navigated and revisited PageViews once', async ({ page }) => {
  const trackerRequests = await interceptTrackers(page);
  await page.goto('/');

  await expect.poll(async () => (await getPixelCalls(page)).length).toBeGreaterThanOrEqual(6);

  let calls = await getPixelCalls(page);
  expect(calls.filter(([name]) => name === 'init')).toEqual([
    ['init', '667113622493855'],
    ['init', '4593714924182384'],
  ]);
  expect(calls.filter(([name, , event]) => name === 'trackSingle' && event === 'PageView')).toHaveLength(2);
  expect(calls.filter(([name, , event]) => name === 'trackSingle' && event === 'ViewContent')).toHaveLength(
    2,
  );

  await page.locator('a[href="/about-us/"]').first().click();
  await expect(page).toHaveURL(/\/about-us\/?$/);
  calls = await getPixelCalls(page);
  expect(calls.filter(([name, , event]) => name === 'trackSingle' && event === 'PageView')).toHaveLength(4);

  await page.locator('a[aria-label="Astro Sushil - Home"]').first().click();
  await expect(page).toHaveURL(/\/$/);
  calls = await getPixelCalls(page);
  expect(calls.filter(([name, , event]) => name === 'trackSingle' && event === 'PageView')).toHaveLength(6);
  expect(calls.some((call) => JSON.stringify(call).includes('utm_'))).toBe(false);
  expect(
    trackerRequests.every((url) => /connect\.facebook\.net|googletagmanager\.com|clarity\.ms/.test(url)),
  ).toBe(true);
});
