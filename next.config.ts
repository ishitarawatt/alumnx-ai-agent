import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const config: NextConfig = {
  // Read from disk at run time, so they must be shipped with the server functions.
  outputFileTracingIncludes: { "/api/chat": ["./kb/**"] },
  serverExternalPackages: ["@electric-sql/pglite", "pg", "mammoth", "unpdf"],
  poweredByHeader: false,
  headers: async () => [{ source: "/(.*)", headers: securityHeaders }],
};

export default config;
