import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@cinewave/shared'],
  images: {
    remotePatterns: [{ protocol: 'https', hostname: '*.supabase.co' }],
  },
  // One address for everyone, so a sign-in on glemovies.com isn't a second device.
  async redirects() {
    return [{
      source: '/:path*',
      has: [{ type: 'host', value: 'glemovies\\.com' }],
      destination: 'https://www.glemovies.com/:path*',
      permanent: true,
    }];
  },
};

export default nextConfig;
