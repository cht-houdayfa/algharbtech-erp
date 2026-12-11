// Algharb ERP service worker: makes the app installable and shows a page when there is no connection.
// Business data is never stored on the device: pages and API calls always go to the server. Only the app's own
// static files (versioned, the same for every company) are kept, so the app opens fast on slow networks.
const VERSION = "v2";
const STATIC = `algharb-static-${VERSION}`;
const SHELL = `algharb-shell-${VERSION}`;
const SHELL_FILES = ["/offline.html", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== STATIC && name !== SHELL) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // The app's build files never change once published (their name holds their hash): cache first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC);
      const hit = await caches.match(request); // the offline page's icons sit in the shell cache
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) cache.put(request, response.clone());
      return response;
    })());
    return;
  }
  // Pages: always from the server; the offline page only when the network fails.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await caches.match("/offline.html")) || Response.error()));
  }
});

// Push notifications (sent by the school or the company's server): shown even when the app is closed.
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let data = {};
  try {
    data = event.data.json();
  } catch {
    data = { title: event.data.text() };
  }
  event.waitUntil(self.registration.showNotification(data.title || "Algharb ERP", {
    body: data.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    lang: data.lang,
    dir: data.dir || "auto",
    tag: data.tag,
    data: { url: data.url || "/" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    for (const client of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) {
      if ("focus" in client) {
        await client.focus();
        return client.navigate(target.href);
      }
    }
    return self.clients.openWindow(target.href);
  })());
});

// Signed out: drop everything kept, except the app's own static files.
self.addEventListener("message", (event) => {
  if (event.data === "signed-out") {
    event.waitUntil((async () => {
      for (const name of await caches.keys()) if (name !== STATIC && name !== SHELL) await caches.delete(name);
    })());
  }
});
