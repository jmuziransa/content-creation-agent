/** @type {import('next').NextConfig} */
const nextConfig = {
  // The Express API runs on 127.0.0.1:4000 behind this Next server —
  // same origin from the browser's point of view.
  async rewrites() {
    return [
      { source: '/api/:path*', destination: 'http://127.0.0.1:4000/api/:path*' },
      { source: '/health', destination: 'http://127.0.0.1:4000/health' }
    ];
  },
  // Allow any host header (sandbox gateway rewrites Host).
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' }
        ]
      }
    ];
  }
};

export default nextConfig;
