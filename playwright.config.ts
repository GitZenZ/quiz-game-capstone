import { defineConfig, devices } from '@playwright/test'

const database = process.env.TEST_DATABASE_URL
if (!database || !new URL(database).pathname.endsWith('_test')) {
  throw new Error('Set TEST_DATABASE_URL to a dedicated PostgreSQL database ending in _test.')
}

const port = process.env.QUIZ_TEST_PORT ?? '3002'
const baseURL = 'http://127.0.0.1:' + port

export default defineConfig({
  outputDir: process.env.QUIZ_TEST_OUTPUT ?? 'test-results',
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  timeout: 65_000,
  fullyParallel: false,
  workers: 1,
  use: { ...devices['Desktop Chrome'], actionTimeout: 10_000, baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run db:migrate && npm run db:seed && npm run start',
    timeout: 60_000,
    env: { DATABASE_URL: database, PORT: port, HOST: '127.0.0.1', PUBLIC_ORIGIN: baseURL },
    url: baseURL + '/api/v1/health',
    reuseExistingServer: false,
  },
})
