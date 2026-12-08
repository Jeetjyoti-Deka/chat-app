import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit .next/standalone: a minimal server.js plus only the node_modules files
  // it actually imports, so the Docker image needs no `pnpm install`.
  output: "standalone",
};

export default nextConfig;
