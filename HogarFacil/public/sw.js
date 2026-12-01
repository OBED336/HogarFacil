const cacheName = "hogarfacil-v7",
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
    "/img/clima/01d.png",
    "/img/clima/02d.png",
    "/img/clima/03d.png",
    "/img/clima/04d.png",
    "/img/clima/09d.png",
    "/img/clima/10d.png",
    "/img/clima/11d.png",
    "/img/clima/13d.png",
    "/img/clima/50d.png",
    "/img/clima/01n.png",
    "/img/clima/02n.png",
    "/img/clima/03n.png",
    "/img/clima/04n.png",
    "/img/clima/09n.png",
    "/img/clima/10n.png",
    "/img/clima/11n.png",
    "/img/clima/13n.png",
    "/img/clima/50n.png",
  ];
self.addEventListener("install", (e) =>
  e.waitUntil(
    (async () => {
      const c = await caches.open(cacheName);
      await c.addAll([...shell, "/api/homes", "/api/products"]);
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
  if (["/api/homes", "/api/products"].includes(u.pathname)) {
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
