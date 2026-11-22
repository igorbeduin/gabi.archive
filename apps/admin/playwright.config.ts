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
    // O `dev:e2e` (package.json, que não aceita comentário) usa `--ignore-lock`: dentro de um agente
    // de IA o `astro dev` sobe em segundo plano e o Playwright o lê como caído (#501).
    command: 'npm run dev:e2e',
    url: 'http://localhost:4326/admin',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
