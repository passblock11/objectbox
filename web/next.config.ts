import type { NextConfig } from 'next';

const api = process.env.API_ORIGIN ?? 'http://localhost:4000';

const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  // lets you open the dev server from a phone on your Wi-Fi
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '172.16.*.*'],
  reactStrictMode: true,
  // In production nginx routes /api straight to the backend; this rewrite is the dev-mode equivalent.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    }];
  },
};
export default config;
