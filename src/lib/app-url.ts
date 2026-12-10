import "server-only";

export function getAppUrl() {
  const configured = process.env.APP_URL;
  if (!configured) {
    throw new Error("APP_URL must be configured.");
  }

  const appUrl = new URL(configured);
  if (
    process.env.NODE_ENV === "production" &&
    appUrl.protocol !== "https:"
  ) {
    throw new Error("APP_URL must use HTTPS in production.");
  }

  return appUrl;
}
