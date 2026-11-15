const shell = 'so-tieu-shell-v2';
const scan = 'so-tieu-ocr-v1';
const shellFiles = [
  './', './index.html', './style.css', './app.js', './data.js', './views.js', './finance.js',
  './auth.js', './ocr.js', './demo.js', './xlsx.js', './manifest.webmanifest',
  './icons/app-192.png', './icons/app-512.png', './icons/maskable.png'
];
const scanFiles = [
  'tesseract.esm.min.js', 'worker.min.js', 'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js', 'vie.traineddata.gz', 'eng.traineddata.gz'
].map(file => './ocr-assets/' + file);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(shell).then(cache => cache.addAll(shellFiles)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('so-tieu-') && key !== shell && key !== scan).map(key => caches.delete(key)));
    await self.clients.claim();
    try {
      const cache = await caches.open(scan);
      await Promise.all(scanFiles.map(async file => {
        if (!(await cache.match(file))) await cache.add(file);
      }));
    } catch (error) {
      console.warn('Sổ Tiêu: dữ liệu quét sẽ tải lại khi cần.', error);
    }
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/auth/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.open(shell).then(cache => cache.match('./index.html'))));
    return;
  }
  const base = new URL(self.registration.scope);
  if (!url.href.startsWith(base.href)) return;
  const relative = './' + url.pathname.slice(base.pathname.length);
  if (!shellFiles.includes(relative) && !scanFiles.includes(relative)) return;
  event.respondWith((async () => {
    const cache = await caches.open(scanFiles.includes(relative) ? scan : shell);
    const cached = await cache.match(relative);
    if (cached) return cached;
    const response = await fetch(event.request);
    if (response.ok) await cache.put(relative,response.clone());
    return response;
  })());
});
