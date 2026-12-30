/* Flat Manager service worker — lean, no libraries.
   Bump VERSION on each deploy that changes the app shell; old caches
   are deleted on activate, and navigations + /api/state are
   network-first, so the app can never stay stale forever.
   Offline: the shell and static assets come from cache, and the last
   successful /api/state answer (this device only) is shown read-only
   with an offline banner. Writes are never cached or queued. */
const VERSION = "flat-manager-v1-2026-12-30";
const SHELL_CACHE = VERSION + "-shell";
const STATE_CACHE = VERSION + "-state";
const SHELL = ["/", "/manifest.webmanifest", "/logo.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith("flat-manager-") && k !== SHELL_CACHE && k !== STATE_CACHE)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Logout: forget the saved flat information on this device. */
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "clear-state") {
    event.waitUntil(caches.delete(STATE_CACHE));
  }
});

async function networkFirstState(request) {
  const cache = await caches.open(STATE_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put("/api/state", response.clone());
    return response;
  } catch {
    const saved = await cache.match("/api/state");
    if (saved) {
      const headers = new Headers(saved.headers);
      headers.set("x-flat-manager-offline", "1");
      return new Response(await saved.text(), { status: 200, headers });
    }
    return new Response(
      JSON.stringify({ me: null, adminNeedsSetup: false, offline: true }),
      { status: 200, headers: { "Content-Type": "application/json", "x-flat-manager-offline": "1" } }
    );
  }
}

async function networkFirstPage(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put("/", response.clone());
    return response;
  } catch {
    return (await cache.match("/")) || Response.error();
  }
}

/* Hashed Next.js assets and images: cache-first (they never change
   under the same name), filled at runtime so the precache stays tiny. */
async function cacheFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return; // writes: network only, never cached
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api/state") {
    event.respondWith(networkFirstState(request));
  } else if (url.pathname.startsWith("/api/")) {
    return; // other API reads (backup etc.): network only
  } else if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
  } else if (
    url.pathname.startsWith("/_next/static/") ||
    /\.(?:svg|png|ico|webmanifest|woff2?)$/.test(url.pathname)
  ) {
    event.respondWith(cacheFirst(request));
  }
});
