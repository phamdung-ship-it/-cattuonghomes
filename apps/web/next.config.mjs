const api = process.env.API_URL || 'http://localhost:3040';

/** @type {import('next').NextConfig} */
export default {
  output: 'standalone',
  // The standalone server must trace the workspace packages that live above this app.
  outputFileTracingRoot: new URL('../..', import.meta.url).pathname,
  transpilePackages: ['@home/ui', '@home/auth'],
  async rewrites() {
    return [
      { source: '/auth/:path*', destination: `${api}/auth/:path*` },
      { source: '/api/:path*', destination: `${api}/:path*` },
    ];
  },
};
