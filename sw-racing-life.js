// Service worker Racing Life, version 20270101racinglife.
const CACHE = 'racing-life-20270101racinglife';
const COQUILLE = ['/', '/racing-life', '/manifest-racing-life.webmanifest?v=20270101racinglife', '/icone-racing-life/192.png?v=20270101racinglife', '/icone-racing-life/512.png?v=20270101racinglife'];
self.addEventListener('install', function(e){ e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(COQUILLE); }).catch(function(){}).then(function(){ return self.skipWaiting(); })); });
self.addEventListener('activate', function(e){ e.waitUntil(caches.keys().then(function(noms){ return Promise.all(noms.filter(function(n){ return n !== CACHE && n.indexOf('racing-life-') === 0; }).map(function(n){ return caches.delete(n); })); }).then(function(){ return self.clients.claim(); })); });
self.addEventListener('fetch', function(e){
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url); if (u.origin !== self.location.origin || u.pathname.indexOf('/api/') === 0) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(function(){ return caches.match('/racing-life').then(function(r){ return r || caches.match('/'); }); }));
    return;
  }
  e.respondWith(fetch(req).then(function(r){ if (r && r.ok) { const copie = r.clone(); caches.open(CACHE).then(function(c){ c.put(req, copie); }).catch(function(){}); } return r; }).catch(function(){ return caches.match(req); }));
});
