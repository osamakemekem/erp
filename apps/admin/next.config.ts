import type { NextConfig } from 'next';
import { apiOrigin, configuredOrigin } from '@erp/ui/hosting';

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
    const api = apiOrigin() + '/api/v1';
    configuredOrigin('ERP_PLATFORM_ORIGIN', 'http://localhost:3402');
    return [
      { source: '/auth-api/:action', destination: api + '/auth/platform/:action' },
      { source: '/platform-api/:path*', destination: api + '/platform/:path*' },
    ];
  },
};
export default config;
