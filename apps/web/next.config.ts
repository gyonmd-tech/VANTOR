import type { NextConfig } from 'next';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ['@vantor/contracts'],
  poweredByHeader: false,
  // The browser only talks to the web origin; /api is proxied to NestJS. Same origin means the
  // session cookie stays first-party (SameSite=Lax) and no CORS is needed (docs/foundation/05 §7).
  async redirects() {
    return [{ source: '/', destination: '/dashboard', permanent: false }];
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
