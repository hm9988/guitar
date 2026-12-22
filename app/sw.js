/* Chỉ lưu "vỏ" của app (giao diện, font, thư viện) để mở nhanh.
 * Sách, tiến độ và mọi dữ liệu lấy từ Google đều KHÔNG đi qua đây và không được lưu xuống máy.
 */
const CACHE = 'guitar-shell-2565c1231129';
const SHELL = ["./", "api.js", "app.js", "fonts/be-vietnam-pro-latin-400-normal.woff2", "fonts/be-vietnam-pro-latin-600-normal.woff2", "fonts/be-vietnam-pro-latin-700-normal.woff2", "fonts/be-vietnam-pro-vietnamese-400-normal.woff2", "fonts/be-vietnam-pro-vietnamese-600-normal.woff2", "fonts/be-vietnam-pro-vietnamese-700-normal.woff2", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "manifest.webmanifest", "mobile.css", "mobile.js", "style.css", "tools.js"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('guitar-shell-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  // Có mạng thì luôn lấy bản mới, mất mạng mới dùng bản đã lưu
  e.respondWith(fetch(e.request, { cache: 'no-cache' })
    .catch(async () => (await caches.match(e.request, { cacheName: CACHE, ignoreSearch: true }))
      || (e.request.mode === 'navigate' && await caches.match('./', { cacheName: CACHE })) || Response.error()));
});
