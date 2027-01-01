import type { NextConfig } from "next";

const privateDeploymentFiles = [
  "backups/**/*",
  "public/backups/**/*",
  ".local-backups/**/*",
  "public/.local-backups/**/*",
  "**/*.akbackup",
  "**/*.backup",
  "**/*.dump",
  "**/backup_data.sql",
  "**/backup_schema.sql",
  "**/key.dpapi",
  "**/.env",
  "**/.env.!(example)",
  "**/*.pem",
  "**/*.key",
  "**/*.p12",
  "**/*.pfx",
];

const nextConfig: NextConfig = {
  // Next dev logs Server Function arguments by default. Never expose account
  // passwords, verification links or other sensitive action inputs in logs.
  logging: { serverFunctions: false },
  // Backups and secret files are never runtime dependencies of a deployable build.
  outputFileTracingExcludes: {
    "/*": privateDeploymentFiles,
    "next-server": privateDeploymentFiles,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    const headers = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
    ];
    if (process.env.NODE_ENV === "production") {
      headers.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000",
      });
    }

    return [{ source: "/:path*", headers }];
  },
};

export default nextConfig;
