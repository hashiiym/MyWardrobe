import { defineConfig } from '@playwright/test';
import fs from 'node:fs';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 3,
  retries: 0,
  use: {
    baseURL: process.env.QA_BASE_URL || 'http://127.0.0.1:3099',
    launchOptions: {
      executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
    },
    trace: 'retain-on-failure',
  },
});
