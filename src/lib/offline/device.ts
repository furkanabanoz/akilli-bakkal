const DEVICE_KEY = "akilli-bakkal-device-id";

export function getOfflineDeviceId(): string {
  if (
    typeof window === "undefined" ||
    !window.isSecureContext
  ) {
    throw new Error("OFFLINE_DEVICE_UNAVAILABLE");
  }

  const existing = window.localStorage.getItem(DEVICE_KEY);

  if (
    existing &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)
  ) {
    return existing;
  }

  const deviceId = window.crypto.randomUUID();

  window.localStorage.setItem(DEVICE_KEY, deviceId);

  return deviceId;
}
