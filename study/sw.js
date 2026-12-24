/* Self-study without internet. This worker looks after study/ only: the player and the phone page must always come
   fresh from the site. The page is taken from the network first, so an update shows at once; the saved copy is used
   only when there is no connection (or no answer in 4 seconds). Opened sets are kept by the page itself (IndexedDB). */
'use strict';
var CACHE = 'livequiz-study v25 · 2026-12-23';
var FILES = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
var SCOPE = new URL('./', self.location.href);

self.addEventListener('install', function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){
    return c.addAll(FILES.map(function(f){ return new Request(new URL(f, SCOPE), { cache: 'reload' }); }));
  }).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){ return k.indexOf('livequiz-study ') === 0 && k !== CACHE; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch', function(e){
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== SCOPE.origin || u.pathname.indexOf(SCOPE.pathname) !== 0) return;   // sets and GitHub: the page handles these
  var page = e.request.mode === 'navigate', key = page ? SCOPE.href : u.origin + u.pathname;
  var net = fetch(e.request).then(function(r){
    if (r.ok && !r.redirected) { var copy = r.clone(); e.waitUntil(caches.open(CACHE).then(function(c){ return c.put(key, copy); })); }
    return r;
  });
  var saved = function(){ return caches.open(CACHE).then(function(c){ return c.match(key); }); };
  e.respondWith(new Promise(function(res, rej){
    var t = setTimeout(function(){ saved().then(function(c){ if (c) res(c); }); }, 4000);
    net.then(function(r){ clearTimeout(t); res(r); }, function(err){ clearTimeout(t); saved().then(function(c){ if (c) res(c); else rej(err); }, rej); });
  }));
});
