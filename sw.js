// Changer VERSION à chaque mise à jour : sinon les téléphones gardent l'ancienne copie.
const VERSION = 'voix-bassa-2';
const FICHIERS = ['./', 'index.html', 'style.css', 'app.js', 'phrases.js', 'stockage.js', 'zip.js', 'saisie.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(cles => Promise.all(cles.filter(c => c.startsWith('voix-bassa-') && c !== VERSION).map(c => caches.delete(c))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r ?? fetch(e.request)));
});
