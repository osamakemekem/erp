import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ERP Field Sales',
    short_name: 'Field Sales',
    start_url: '/',
    display: 'standalone',
    background_color: '#f7f8fb',
    theme_color: '#15393b',
    icons: [
      { src: '/icon', sizes: '192x192', type: 'image/png' },
      { src: '/apple-icon', sizes: '512x512', type: 'image/png' },
    ],
  };
}
