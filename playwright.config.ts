import { defineConfig } from '@playwright/test';

// Small smoke suite: builds the production bundle, serves it with
// `vite preview`, and drives one complete booth loop (start -> correct call
// -> misses -> results -> tag save -> leaderboard persists after reload).
// Requires Playwright browsers: `npx playwright install chromium`.
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
