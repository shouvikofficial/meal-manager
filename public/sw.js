/* Flat Manager service worker — lean, no libraries.
   Bump VERSION on each deploy that changes the app shell; old caches
   are deleted on activate, and navigations + /api/state are
   network-first, so the app can never stay stale forever.
   Offline: the shell and static assets come from cache, and the last
   successful /api/state answer (this device only) is shown read-only
   with an offline banner. Writes are never cached or queued.
   Push: only the manual due reminder — a flatmate who is owed money
   taps Remind and this device shows one notification. Tapping it
   opens the Due page. Nothing is ever pushed automatically. */
const VERSION = "flat-manager-v65-2026-12-31";
const SHELL_CACHE = VERSION + "-shell";
const STATE_CACHE = VERSION + "-state";
const SHELL = ["/", "/manifest.webmanifest", "/logo.svg"];
/* OCR assets (/ocr/*, several MB, same-origin): cached cache-first
   in their own cache that survives app-shell version bumps, so a
   deploy does not force phones to download them again. Bump the
   suffix only when the tesseract version changes. */
const OCR_CACHE = "flat-manager-ocr-v1";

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
        .filter((k) => k.startsWith("flat-manager-") && k !== SHELL_CACHE && k !== STATE_CACHE && k !== OCR_CACHE)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Manual due reminder push (the only push this app sends). */
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* keep defaults */ }
  const title = data.title || "বাকি টাকা · Flat Manager";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "",
    // PNG icons render reliably in Android's notification bar
    // (SVG often shows as a blank/generic icon there).
    icon: "/api/icon/192",
    badge: "/api/icon/192",
    tag: data.tag || "due-reminder",
    // A fresh reminder for the same pair alerts again instead of
    // silently replacing the old one.
    renotify: true,
    vibrate: [80, 40, 80],
    timestamp: Date.now(),
    // Safe where unsupported (ignored): one clear action, same as
    // tapping the notification — open the Due page.
    actions: [{ action: "open-due", title: "বাকি দেখুন" }],
    data: { url: data.url || "/?section=due" },
  }));
});

/* Tap on the reminder: open the app on the Due page. */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/?section=due";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.focus();
        client.postMessage({ type: "open-section", section: "due" });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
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
async function cacheFirst(request, cacheName = SHELL_CACHE) {
  const cache = await caches.open(cacheName);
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
  } else if (url.pathname.startsWith("/ocr/")) {
    event.respondWith(cacheFirst(request, OCR_CACHE));
  } else if (
    url.pathname.startsWith("/_next/static/") ||
    /\.(?:svg|png|ico|webmanifest|woff2?)$/.test(url.pathname)
  ) {
    event.respondWith(cacheFirst(request));
  }
});
