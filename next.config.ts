import type { NextConfig } from "next";

// A static site in out/: every run and question is its own page, and no server is needed.
const config: NextConfig = { output: "export", trailingSlash: true, devIndicators: false };

export default config;
