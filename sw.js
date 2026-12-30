// Sorgt dafür, dass die App auch ohne Internet startet.
const APP = "app-v3", BILDER = "bilder-v1";
const DATEIEN = ["./", "index.html", "style.css", "einstellungen.js", "anilist.js", "abgleich.js", "termine.js", "anschluss.js", "neuigkeiten.js", "app.js", "manifest.webmanifest", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", e => e.waitUntil(caches.open(APP).then(c => c.addAll(DATEIEN.map(d => new Request(d, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(n => /^(app|bilder)-/.test(n) && n !== APP && n !== BILDER).map(n => caches.delete(n)))).then(() => self.clients.claim())));

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin === location.origin) e.respondWith(appDatei(e));
  else if (e.request.destination === "image") e.respondWith(bild(e));
});

// Neueste Version holen, nach 3 Sekunden oder offline die gespeicherte nehmen
async function appDatei(e) {
  const c = await caches.open(APP);
  const netz = fetch(e.request, { cache: "no-cache" }).then(async r => { if (r.ok) await c.put(e.request, r.clone()); return r; });
  e.waitUntil(netz.catch(() => {}));
  const gespeichert = await c.match(e.request, { ignoreSearch: true });
  if (!gespeichert) return netz;
  return Promise.race([netz.catch(() => gespeichert), new Promise(r => setTimeout(() => r(gespeichert), 3000))]);
}
async function bild(e) {
  const c = await caches.open(BILDER), da = await c.match(e.request);
  if (da) return da;
  const r = await fetch(e.request);
  if (r.ok || r.type === "opaque") {
    const kopie = r.clone();
    e.waitUntil(c.put(e.request, kopie).then(async () => { const k = await c.keys(); if (k.length > 500) await Promise.all(k.slice(0, 50).map(x => c.delete(x))); }).catch(() => {}));
  }
  return r;
}
