// 离线支持：优先取网络最新版，断网或网络过慢时使用缓存。
const CACHE = 'lucky-draw-v1';
const ASSETS = ['./', 'style.css', 'app.js', 'fonts/title.woff2', 'fonts/digits.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request, { ignoreSearch: true });
    const network = fetch(request).then(res => {
      if (cached && res.ok && !res.redirected) e.waitUntil(cache.put(request, res.clone()));
      return res;
    });
    if (!cached) return network;
    e.waitUntil(network.catch(() => {})); // 即使先返回缓存，也在后台完成更新
    const slow = new Promise(resolve => setTimeout(resolve, 2500, cached));
    return Promise.race([network.catch(() => cached), slow]);
  })());
});
