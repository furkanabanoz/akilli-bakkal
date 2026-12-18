const CACHE_PREFIX = "akilli-bakkal-";
const CACHE_NAME = `${CACHE_PREFIX}v5`;
const POS_SHELL = "/pos-offline.html";

const OFFLINE_URL = "/offline.html";

const STATIC_FILES = [
  POS_SHELL,
  "/offline-pos.js",
  "/offline-pos.css",
  "/theme-init.js",
  OFFLINE_URL,
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_FILES)).then(() => self.skipWaiting())
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type !== "PREPARE_OFFLINE_ASSETS") return;
  event.waitUntil(caches.open(CACHE_NAME)
    .then((cache) => cache.addAll(STATIC_FILES.map((url) => new Request(url, { cache: "reload", credentials: "omit" }))))
    .then(() => event.ports[0]?.postMessage({ ready: true }))
    .catch(() => event.ports[0]?.postMessage({ ready: false })));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();

      await Promise.all(
        keys
          .filter(
            (key) =>
              key.startsWith(CACHE_PREFIX) &&
              key !== CACHE_NAME
          )
          .map((key) => caches.delete(key))
      );

      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // Cache only public fallback assets; never authenticated Next HTML,
  // RSC payloads, API responses, or development runtime chunks.
  if (STATIC_FILES.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const response = await fetch(request, { cache: "no-store", signal: AbortSignal.timeout(5000) });
          if (response.ok) await cache.put(url.pathname, response.clone());
          else return (await cache.match(url.pathname)) || response;
          return response;
        } catch {
          return (await cache.match(url.pathname)) || new Response("Offline dosya bulunamadı.", { status: 503 });
        }
      })()
    );

    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          return response;
        } catch {
          const cache = await caches.open(CACHE_NAME);

          if (url.pathname === "/sales" || url.pathname === "/") {
            const shell = await cache.match(POS_SHELL);
            if (shell) return shell;
          }

          return (await cache.match(OFFLINE_URL)) ||
            new Response("Baglanti kesildi.", {
              status: 503,
              headers: {
                "Content-Type": "text/plain; charset=utf-8",
              },
            });
        }
      })()
    );
  }
});
