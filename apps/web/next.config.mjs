/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  allowedDevOrigins: [
    ...(process.env.WEB_DEV_ORIGINS || 'localhost,127.0.0.1')
      .split(',').map(s => s.trim()).filter(Boolean)
  ],
  async rewrites() {
    const apiTarget = process.env.API_URL || 'http://127.0.0.1:4000';
    return [
      { source: '/api/:path*', destination: `${apiTarget}/api/:path*` },
      { source: '/health', destination: `${apiTarget}/health` }
    ];
  },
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
