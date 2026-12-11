/** @type {import('next').NextConfig} */
const nextConfig = {
  // Build into NEXT_DIST_DIR when set — lets us compile a new build next to
  // the running one and swap it in with a ~seconds-long web restart instead
  // of minutes of 500s while `next build` empties the live .next.
  distDir: process.env.NEXT_DIST_DIR || '.next',

  // The Express API runs on 127.0.0.1:4000 behind this Next server —
  // same origin from the browser's point of view.
  //
  // allowedDevOrigins (audit WE-08): origins are configuration, not a
  // committed list — the old default trusted every *.trycloudflare.com host,
  // a domain anyone can mint in seconds, next to a long-dead tunnel hostname.
  // Set WEB_DEV_ORIGINS="host1,host2" when tunneling the dev server.
  allowedDevOrigins: [
    ...(process.env.WEB_DEV_ORIGINS || 'localhost,127.0.0.1')
      .split(',').map(s => s.trim()).filter(Boolean)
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
