import type { NextConfig } from "next";

const privateBackupFiles = [
  "backups/**/*",
  ".local-backups/**/*",
  "**/*.akbackup",
  "**/*.backup",
  "**/*.dump",
  "**/backup_data.sql",
  "**/backup_schema.sql",
  "**/key.dpapi",
];

const nextConfig: NextConfig = {
  // Operator files are never runtime dependencies of a deployable build.
  outputFileTracingExcludes: {
    "/*": privateBackupFiles,
    "next-server": privateBackupFiles,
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
