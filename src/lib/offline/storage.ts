export async function requestPersistentStorage(): Promise<boolean> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage?.persist
  ) {
    return false;
  }

  try {
    if (await navigator.storage.persisted()) {
      return true;
    }

    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getOfflineStorageStatus() {
  const storage = navigator.storage;

  const estimate = await storage?.estimate?.();
  const persistent = await storage?.persisted?.();

  return {
    persistent: persistent ?? false,
    usage: estimate?.usage ?? null,
    quota: estimate?.quota ?? null,
  };
}
