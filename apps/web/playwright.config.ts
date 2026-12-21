import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against a running stack (API on :4000, web on :3000).
 * Start it with `npm run infra`, `npm run dev:server`, `npm run dev:web`, then `npm run test:e2e -w apps/web`.
 * PW_CHANNEL=chrome uses an installed Google Chrome instead of Playwright's bundled Chromium.
 */
const channel = process.env.PW_CHANNEL || undefined;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel }, testMatch: /mobile\.spec\.ts/ },
  ],
});
