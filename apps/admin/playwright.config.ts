import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  use: {
    // `astro dev` binds to whatever `localhost` resolves to. Asking for
    // 127.0.0.1 hangs on hosts where localhost is IPv6-only.
    baseURL: 'http://localhost:4326',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev:e2e',
    url: 'http://localhost:4326/admin',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
