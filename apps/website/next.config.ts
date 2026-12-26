import type { NextConfig } from 'next';
import { apiOrigin } from '@erp/ui/hosting';

const config: NextConfig = {
  transpilePackages: ['@erp/ui', '@erp/i18n'],
  poweredByHeader: false,
  experimental: { turbopackFileSystemCacheForDev: false },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
    ] }];
  },
  async rewrites() {
    return [{ source: '/public-billing-api/prices', destination: apiOrigin() + '/api/v1/public-billing/prices' }];
  },
};
export default config;
