/** @type {import('next').NextConfig} */
const nextConfig = {
  // The Express API runs on 127.0.0.1:4000 behind this Next server —
  // same origin from the browser's point of view.
  //
  // allowedDevOrigins: the console is reached through the Cloudflare
  // quick-tunnel domain (and locally) — without this the dev server
  // logs "Cross origin request detected" for every /_next/* resource.
  allowedDevOrigins: [
    'flyer-accommodation-accessory-forecasts.trycloudflare.com',
    '*.trycloudflare.com',
    'localhost',
    '127.0.0.1'
  ],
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
