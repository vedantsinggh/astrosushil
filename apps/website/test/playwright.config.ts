import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: /\.e2e\.ts$/,
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:3101',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: 'node start-next.mjs',
    url: 'http://127.0.0.1:3101/',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
