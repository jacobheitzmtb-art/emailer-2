import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["chrome-launcher", "lighthouse", "playwright", "playwright-core"],
};

export default nextConfig;
