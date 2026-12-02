/* ==========================================================================
   SERVICE WORKER — FYNCOFFEE POS
   - Aplikasi (HTML/CSS/JS/gambar) disimpan di perangkat -> bisa dibuka offline.
   - Panggilan ke Google Apps Script TIDAK pernah disentuh (selalu langsung ke jaringan).
   - Naikkan VERSION setiap kali file aplikasi diubah agar perangkat memperbarui cache.
   ========================================================================== */
const VERSION = "v11.0.1";
const CACHE_APP = "fyn-app-" + VERSION;
const CACHE_RUNTIME = "fyn-runtime-v1"; // font Google & aset lain; tidak dihapus saat update

const PRECACHE = [
  "./",
  "./index.html",
  "./struk.html",
  "./customer.html",
  "./style.css",
  "./ui.js",
  "./script.js",
  "./history.js",
  "./struk.js",
  "./offline.js",
  "./bt-printer.js",
  "./pwa.js",
  "./manifest.webmanifest",
  "./Logo%20no%20background.png",
  "./Logo%20struk.png",
  "./QR.png",
  "./icons/icon-96.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_APP);
      // satu per satu: satu file gagal tidak membatalkan seluruh instalasi
      await Promise.all(
        PRECACHE.map(async (url) => {
          try {
            const res = await fetch(new Request(url, { cache: "reload" }));
            if (res && res.ok) await cache.put(url, res);
          } catch (e) {
            /* dilewati */
          }
        }),
      );
    })(),
  );
  // SW baru menunggu sampai pengguna menekan "Muat ulang" (dikirim lewat pesan)
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => n.startsWith("fyn-app-") && n !== CACHE_APP)
          .map((n) => caches.delete(n)),
      );
      if (self.registration.navigationPreload) {
        try { await self.registration.navigationPreload.enable(); } catch (e) {}
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function isApi(url) {
  return /(^|\.)script\.google(usercontent)?\.com$/.test(url.hostname);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (isApi(url)) return; // API Google: langsung ke jaringan

  // ---------- Halaman (navigasi): jaringan dulu (maks 4 dtk), lalu cache ----------
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_APP);
        try {
          const preload = event.preloadResponse ? await event.preloadResponse : null;
          const res = preload || (await fetchWithTimeout(req, 4000));
          if (res && res.ok && url.origin === location.origin) {
            cache.put(req, res.clone()).catch(() => {});
          }
          return res;
        } catch (e) {
          const hit =
            (await cache.match(req, { ignoreSearch: true })) ||
            (await cache.match("./index.html")) ||
            (await cache.match("./"));
          if (hit) return hit;
          return new Response(
            "<meta charset=utf-8><meta name=viewport content='width=device-width'><body style='font-family:sans-serif;padding:24px'><h2>Sedang offline</h2><p>Buka aplikasi sekali saat online agar bisa dipakai offline.</p>",
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
          );
        }
      })(),
    );
    return;
  }

  // ---------- Aset satu domain: cache dulu, perbarui di latar ----------
  if (url.origin === location.origin) {
    event.respondWith(staleWhileRevalidate(req, CACHE_APP, true));
    return;
  }

  // ---------- Font Google & library PDF (cdnjs): cache runtime ----------
  if (/(fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com)$/.test(url.hostname)) {
    event.respondWith(staleWhileRevalidate(req, CACHE_RUNTIME, false));
  }
});

function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    fetch(req).then(
      (r) => { clearTimeout(t); resolve(r); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

async function staleWhileRevalidate(req, cacheName, ignoreSearch) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreSearch });
  const network = fetch(req)
    .then((res) => {
      if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone()).catch(() => {});
      return res;
    })
    .catch(() => null);
  if (cached) { network.catch(() => {}); return cached; }
  const res = await network;
  return res || new Response("", { status: 504, statusText: "Offline" });
}
