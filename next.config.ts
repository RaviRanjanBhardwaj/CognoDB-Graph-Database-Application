import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  /*
   * Pin the workspace root to this directory. Without it, Turbopack walks up
   * looking for a lockfile and can pick one up from a parent directory.
   */
  turbopack: { root: projectRoot },

  // Keep the dev-only overlay badge out of documentation screenshots.
  devIndicators: false,
};

export default nextConfig;
