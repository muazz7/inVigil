import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  // The protocol package ships as workspace TypeScript-built CJS; Next needs to
  // be told to run it through its own pipeline.
  transpilePackages: ['@invigil/protocol'],
  poweredByHeader: false,
  experimental: {
    typedRoutes: true,
  },
  eslint: {
    // Linting is a separate CI step (`pnpm lint`); don't run it twice.
    ignoreDuringBuilds: true,
  },
};

export default config;
