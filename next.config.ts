import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Linting is run separately (npm run lint); don't block production builds.
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
