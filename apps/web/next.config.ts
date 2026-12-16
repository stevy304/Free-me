import type { NextConfig } from 'next';

/** Where the web server reaches the API on the private network (never exposed to browsers). */
const api = (process.env.API_INTERNAL_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

const config: NextConfig = {
  reactStrictMode: true,
  // No Next.js developer badge in the corner while running `npm run dev`.
  devIndicators: false,
  poweredByHeader: false,
  output: 'standalone',
  // `npm run dev` in GitHub Codespaces is opened through the forwarded https address.
  allowedDevOrigins: ['*.app.github.dev', '*.preview.app.github.dev'],
  experimental: {
    // Pages opened in the last 30 seconds are shown again at once (Home, Following, You from the dock) instead of being
    // rendered again on the server; prefetched loading screens are kept 5 minutes. Actions that change what a page shows
    // (follow, settings, plans…) call router.refresh(), which drops these copies.
    staleTimes: { dynamic: 300, static: 600 },
    // Forwarded /api request bodies are capped at 10 MB by default; upload parts (UPLOAD_PART_MB, 16 MB) and
    // thumbnails pass through here with the local storage driver. In production, parts go straight to object storage.
    middlewareClientMaxBodySize: '64mb',
  },
  async redirects() {
    // Earlier addresses keep working.
    return [
      { source: '/shorts', destination: '/moments', permanent: true },
      { source: '/studio', destination: '/hub', permanent: true },
      { source: '/feed/subscriptions', destination: '/following', permanent: true },
      { source: '/history', destination: '/trail', permanent: true },
      { source: '/ads', destination: '/studio/ads', permanent: true },
    ];
  },
  async rewrites() {
    return [
      // The browser talks to one origin: /api/* is forwarded to the API, so session cookies stay first-party.
      { source: '/api/:path*', destination: `${api}/api/:path*` },
      // Channel addresses look like /@handle.
      { source: '/@:handle', destination: '/channel/:handle' },
    ];
  },
  async headers() {
    return [{
      // The service worker must always be the latest one (its own code decides what the app keeps offline).
      source: '/sw.js',
      headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Service-Worker-Allowed', value: '/' }],
    }, {
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Frame-Options', value: 'DENY' },
        // Browsers keep to HTTPS for a year once they have seen the site over it (ignored over plain HTTP in development).
        { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        // No plugins, no <base> hijacking, never inside another site's frame. Scripts are not restricted here: that needs
        // per-request nonces in Next.js (see SECURITY.md).
        { key: 'Content-Security-Policy', value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'" },
        // Camera, microphone and screen sharing only for Getplay's own pages (Live Studio); never for embedded sites.
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), display-capture=(self), geolocation=()' },
      ],
    }];
  },
};

export default config;
