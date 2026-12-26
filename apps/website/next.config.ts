import type { NextConfig } from 'next';
import { apiOrigin } from '@erp/ui/hosting';

const config: NextConfig = {
  transpilePackages: ['@erp/ui', '@erp/i18n'],
  poweredByHeader: false,
  experimental: { turbopackFileSystemCacheForDev: false },
  async rewrites() {
    return [{ source: '/public-billing-api/prices', destination: apiOrigin() + '/api/v1/public-billing/prices' }];
  },
};
export default config;
