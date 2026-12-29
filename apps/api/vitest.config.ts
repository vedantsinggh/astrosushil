import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    exclude: ['**/node_modules/**', '**/dist/**'],
    // Answers calls to third parties locally so no test reaches a real gateway (see the file).
    setupFiles: [
      path.resolve(__dirname, 'tests/setup/no-external-network.ts'),
      path.resolve(__dirname, 'tests/setup/test-storage.ts'),
    ],
    pool: 'forks',
    env: {
      NODE_ENV: 'test',
      PUBLIC_API_URL: 'https://api.example.test',
      DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres_password@localhost:5432/astro_sushil_test?schema=public',
      JWT_SECRET: 'super_secret_jwt_key_that_is_at_least_32_characters_long_for_testing_1234567890',
    },
    alias: [
      { find: '@astro/shared', replacement: path.resolve(__dirname, '../../packages/shared/src/index.ts') },
      { find: '@astro/astrology-engine', replacement: path.resolve(__dirname, '../../packages/astrology-engine/src/index.ts') },
      { find: '@astro/gupta-nadi-engine', replacement: path.resolve(__dirname, '../../packages/gupta-nadi-engine/src/index.ts') },
      { find: '@astro/prediction-engine', replacement: path.resolve(__dirname, '../../packages/prediction-engine/src/index.ts') },
      { find: '@astro/report-engine', replacement: path.resolve(__dirname, '../../packages/report-engine/src/index.ts') },
    ],
  },
});


