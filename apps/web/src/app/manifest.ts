import type { MetadataRoute } from 'next';

/** Installable app (brand kit: vantor-brand/README.md). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Vantor ERP',
    short_name: 'Vantor',
    start_url: '/dashboard',
    display: 'standalone',
    theme_color: '#0F141B',
    background_color: '#F4F5F8',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
