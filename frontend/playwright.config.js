import { defineConfig } from '@playwright/test';

const APP = 'http://127.0.0.1:5287';
const API = 'http://127.0.0.1:8099';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,   // one browser: each extra one costs ~1 GB of RAM
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: APP,
    trace: 'on-first-retry',
  },
  webServer: [
    {
      command: 'python -m tests.fake_server 8099',
      cwd: '../backend',
      url: `${API}/api/health`,
      reuseExistingServer: !process.env.CI,
      env: { ALLOWED_ORIGINS: APP, RATE_LIMIT: '100000', LLM_RATE_LIMIT: '100000' },
    },
    {
      command: 'node node_modules/vite/bin/vite.js --port 5287 --strictPort',
      url: APP,
      reuseExistingServer: !process.env.CI,
      env: {
        VITE_API_BASE: API,
        VITE_SPOTIFY_CLIENT_ID: 'test-client',
        VITE_SPOTIFY_REDIRECT_URI: `${APP}/callback`,
      },
    },
  ],
});
