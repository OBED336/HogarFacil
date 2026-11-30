const cacheName = "hogarfacil-v14",
  shell = [
    "/",
    "/app.js",
    "/style.css",
    "/manifest.webmanifest",
    "/img/icon-192.png",
    "/img/icon-512.png",
    "/img/casa1.jpg",
    "/img/casa2.jpg",
    "/img/portada.jpg",
  ];
self.addEventListener("install", (e) =>
  e.waitUntil(
    (async () => {
      const c = await caches.open(cacheName);
      await c.addAll([...shell, "/api/homes"]);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith("hogarfacil-") && k !== cacheName)
          await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request).catch(() => caches.match("/").then((r) => r || Response.error())),
    );
    return;
  }
  if (u.pathname === "/api/homes") {
    e.respondWith(
      (async () => {
        const c = await caches.open(cacheName);
        try {
          const r = await fetch(e.request);
          if (r.ok) await c.put(u.pathname, r.clone());
          return r;
        } catch {
          return (await c.match(u.pathname)) || Response.error();
        }
      })(),
    );
    return;
  }
  if (shell.includes(u.pathname))
    e.respondWith(caches.match(u.pathname).then((c) => c || fetch(e.request)));
});
