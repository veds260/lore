import { defineConfig, devices } from '@playwright/test';
import { E2E, hostedEnv, selfHostEnv } from './tests/e2e/env';

// Run through `npm run test:e2e`, which makes the throwaway database and the build
// first (tests/e2e/run.ts). Both servers share that database: the self-hosted
// specs claim the empty instance first, everything else runs after them.

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    { name: 'selfhost', testMatch: 'selfhost.spec.ts', use: { baseURL: E2E.selfHostUrl } },
    { name: 'hosted', testMatch: 'hosted.spec.ts', use: { baseURL: E2E.hostedUrl }, dependencies: ['selfhost'] },
    { name: 'mcp', testMatch: 'mcp.spec.ts', dependencies: ['selfhost'] },
  ],
  webServer: [
    {
      command: `npx next start -H 127.0.0.1 -p ${E2E.selfHostPort}`,
      url: `${E2E.selfHostUrl}/api/health`,
      env: selfHostEnv(),
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: process.env.E2E_DEBUG ? 'pipe' : 'ignore',
      stderr: 'pipe',
    },
    {
      command: `npx next start -H 127.0.0.1 -p ${E2E.hostedPort}`,
      url: `${E2E.hostedUrl}/api/health`,
      env: hostedEnv(),
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: process.env.E2E_DEBUG ? 'pipe' : 'ignore',
      stderr: 'pipe',
    },
  ],
});
