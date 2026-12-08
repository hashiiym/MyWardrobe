import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  experimental: {
    turbopackPluginRuntimeStrategy: 'forceWorkerThreads',
  },
};

export default nextConfig;
