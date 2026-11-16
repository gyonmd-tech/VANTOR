import type { NextConfig } from 'next';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ['@vantor/contracts'],
  poweredByHeader: false,
  // The /api proxy waits up to 30 s by default; an Asisten AI answer (several model rounds) or a
  // connection test to a slow provider can take longer (ADR-035). The API has its own timeouts.
  experimental: { proxyTimeout: 150_000 },
  // The browser only talks to the web origin; /api is proxied to NestJS. Same origin means the
  // session cookie stays first-party (SameSite=Lax) and no CORS is needed (docs/foundation/05 §7).
  async redirects() {
    return [{ source: '/', destination: '/dashboard', permanent: false }];
  },
  // The register's service worker must never be cached itself (Next PWA guide §8).
  async headers() {
    return [
      {
        source: '/pos-sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_ORIGIN}/api/:path*` }];
  },
  turbopack: {
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' },
    },
  },
};

export default nextConfig;
