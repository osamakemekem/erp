import { defineConfig } from '@playwright/test';
import { loadEnvFile } from 'node:process';
import { apiOrigin, browserOrigin, marketingOrigin, platformKeyOrigin, representativeOrigin } from './tests/verification-origins';

try {
  loadEnvFile();
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

const projects = process.argv.flatMap((argument, index) => {
  if (argument === '--project') return [process.argv[index + 1] ?? ''];
  return argument.startsWith('--project=') ? [argument.slice('--project='.length)] : [];
});
const uiServers = [
  { app: 'web', url: browserOrigin.company },
  { app: 'admin', url: browserOrigin.platform },
  { app: 'website', url: marketingOrigin },
  { app: 'representative', url: representativeOrigin },
].map(({ app, url }) => ({
  command: 'pnpm --filter @erp/' + app + (process.env.ERP_VERIFY_PORT_BASE
    ? ' exec next start --hostname 127.0.0.1 --port ' + new URL(url).port : ' start'),
  url,
  env: { NODE_ENV: 'production', ...(app === 'admin' && process.env.ERP_VERIFY_PORT_BASE
    ? { ERP_PLATFORM_ORIGIN: platformKeyOrigin } : {}) },
}));
export default defineConfig({
  testDir: './tests',
  workers: 3,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: { browserName: 'chromium' },
  webServer: [
    ...(projects.length === 1 && projects[0] === 'infra' ? [] : uiServers),
    {
      command: 'pnpm --filter @erp/api start',
      stderr: 'pipe',
      url: apiOrigin + '/api/v1/health',
      env: process.env.ERP_VERIFY_API_DATABASE_URL ? { DATABASE_URL: process.env.ERP_VERIFY_API_DATABASE_URL } : {},
    },
  ],
  projects: [
    { name: 'ui', testMatch: ['ui.spec.ts', 'auth-ui.spec.ts', 'customer-support-ui.spec.ts', 'organizations-ui.spec.ts', 'organization-access-ui.spec.ts', 'platform-ui.spec.ts', 'ledger-ui.spec.ts', 'master-data-ui.spec.ts', 'inventory-ui.spec.ts', 'purchasing-ui.spec.ts', 'sales-ui.spec.ts', 'treasury-ui.spec.ts', 'treasury-opening-ui.spec.ts', 'pos-ui.spec.ts', 'crm-ui.spec.ts', 'representative-ui.spec.ts', 'commerce-ui.spec.ts', 'fixed-assets-ui.spec.ts', 'hr-ui.spec.ts', 'projects-ui.spec.ts', 'manufacturing-ui.spec.ts', 'payment-gateways-ui.spec.ts', 'platform-billing-ui.spec.ts', 'analytics-ui.spec.ts'] },
    { name: 'infra', testMatch: ['infra.spec.ts', 'auth-api.spec.ts', 'auth-mail-api.spec.ts', 'organizations-api.spec.ts', 'organization-access-api.spec.ts', 'platform-api.spec.ts', 'ledger-api.spec.ts', 'master-data-api.spec.ts', 'inventory-api.spec.ts', 'purchasing-api.spec.ts', 'treasury-opening-api.spec.ts', 'saudi-distributor-api.spec.ts'], use: { baseURL: apiOrigin } },
  ],
});
