import type { NextConfig } from 'next';
import { apiOrigin, configuredOrigin } from '@erp/ui/hosting';

const config: NextConfig = {
  transpilePackages: ['@erp/ui','@erp/i18n'],
  poweredByHeader: false,
  experimental: { turbopackFileSystemCacheForDev: false },
  async headers() {
    apiOrigin();
    configuredOrigin('REPRESENTATIVE_WEB_ORIGIN', 'http://127.0.0.1:3404');
    configuredOrigin('ERP_WORKSPACE_ORIGIN', 'http://127.0.0.1:3400');
    return [
      { source: '/:path*', headers: [
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
        { key: 'Permissions-Policy', value: 'geolocation=(self)' },
      ] },
      { source: '/worker.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }] },
    ];
  },
};
export default config;
