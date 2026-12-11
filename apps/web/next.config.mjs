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
    // API_URL (set by docker-compose to http://api:4000) decides where the
    // /api proxy goes — the old hard-coded 127.0.0.1:4000 pointed at the web
    // container itself inside compose, so every /api route 404'd. Local dev
    // keeps the loopback default.
    const apiTarget = process.env.API_URL || 'http://127.0.0.1:4000';
    return [
      { source: '/api/:path*', destination: `${apiTarget}/api/:path*` },
      { source: '/health', destination: `${apiTarget}/health` }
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
