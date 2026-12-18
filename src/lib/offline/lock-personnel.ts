import { getOfflineDb } from "./db";
import { clearPreparedPosSession } from "./recovery-session";

export async function lockPersonalSessions() {
  await clearPreparedPosSession();
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel("akilli-bakkal-personnel-lock");
    channel.postMessage("lock");
    channel.close();
  }
  // Only transient access is cleared; sales, profiles and queues are preserved.
  await getOfflineDb().deviceActiveUsers.clear().catch(() => undefined);
}
