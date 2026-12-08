// 서비스워커: 앱 파일만 캐시해서 오프라인에서도 열리게 한다. 자료는 IndexedDB에 있고 서버로 가지 않는다.
// 앱 파일을 고치면 VERSION을 올려야 휴대폰에 새 버전이 반영된다.
const VERSION = 'v4';
const CACHE = `taxbook-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './notice.html',
  './income-notice.html',
  './withholding-notice.html',
  './example.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/db.js',
  './js/util.js',
  './js/tax.js',
  './js/csv.js',
  './js/ledger.js',
  './js/schedule.js',
  './js/views/common.js',
  './js/views/ledger.js',
  './js/views/vat.js',
  './js/views/income.js',
  './js/views/schedule.js',
  './js/views/settings.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('taxbook-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}); }
      return res;
    }).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))),
  );
});
