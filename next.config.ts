import type { NextConfig } from 'next';

const isLocalWindows = process.platform === 'win32' && !process.env.VERCEL;

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  ...(isLocalWindows
    ? {
        experimental: {
          turbopackPluginRuntimeStrategy: 'forceWorkerThreads' as const,
        },
      }
    : {}),
};

export default nextConfig;
