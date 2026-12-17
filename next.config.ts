import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // tesseract.js dynamically requires its own worker-script file by path at
  // runtime; Next's Server Components bundler rewrites that path and breaks
  // it ("Cannot find module '.../worker-script/node/index.js'"). Opting it
  // out of bundling makes it use plain Node `require` instead, which works.
  serverExternalPackages: ["tesseract.js"],
};

export default nextConfig;
