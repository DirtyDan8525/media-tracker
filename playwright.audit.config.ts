import { execFileSync } from 'node:child_process';
import { defineConfig } from '@playwright/test';
import { AUDIT_PORT, BASE_URL } from './packages/web/e2e/audit/shared';

// The screen audit (npm run audit:screens; docs/SETUP.md "Checking every screen"): seeds several people on one
// `wrangler dev` server (no DEV_EMAIL, so each has a real session), then visits every screen in every viewport/theme
// and writes audit-report/index.html. Separate from the e2e run (playwright.config.ts never matches *.audit.ts).
if (!process.env.E2E_BUILT) {
  if (!process.env.E2E_SKIP_BUILD) {
    execFileSync('npm', ['run', 'build', '-w', 'packages/web'], { stdio: 'inherit', shell: process.platform === 'win32' });
  }
  process.env.E2E_BUILT = '1';
}

export default defineConfig({
  testDir: 'packages/web/e2e/audit',
  outputDir: 'test-results/audit',
  globalSetup: './packages/web/e2e/audit/global-setup.ts',
  globalTeardown: './packages/web/e2e/audit/global-teardown.ts',
  workers: Number(process.env.AUDIT_WORKERS ?? 4),
  retries: 0,
  reporter: [['list']],
  use: { channel: 'chrome', baseURL: BASE_URL, serviceWorkers: 'block', actionTimeout: 10_000, navigationTimeout: 30_000 },
  projects: [
    { name: 'seed', testMatch: /seed\.audit\.ts$/ },
    { name: 'screens', testMatch: /screens\.audit\.ts$/, dependencies: ['seed'], fullyParallel: true },
  ],
  webServer: {
    command: `node e2e/serve.mjs ${AUDIT_PORT} --multi-user`,
    url: `${BASE_URL}/api/health`,
    timeout: 120_000,
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
