// Service worker Paddock, version 20270101paddock2.
// Identité racine propre sur paddock.n-turf.net, coquille hors ligne réelle,
// aucun ancien cache TA-GA-DADA gardé.
const CACHE = 'paddock-20270101paddock2';
const COQUILLE = [
  '/',
  '/paddock',
  '/manifest-paddock.webmanifest?v=20270101paddock2',
  '/icone-paddock/192.png?v=20270101paddock2',
  '/icone-paddock/512.png?v=20270101paddock2',
  '/icone-paddock/192-masque.png?v=20270101paddock2',
  '/icone-paddock/512-masque.png?v=20270101paddock2'
];
self.addEventListener('install', function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(COQUILLE); }).catch(function(){}).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(noms){
    return Promise.all(noms.filter(function(nom){ return nom !== CACHE; }).map(function(nom){ return caches.delete(nom); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch', function(e){
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(function(r){
      const copie = r.clone();
      caches.open(CACHE).then(function(c){ c.put('/', copie); }).catch(function(){});
      return r;
    }).catch(function(){
      return caches.match('/').then(function(r){ return r || caches.match('/paddock'); });
    }));
    return;
  }
  if (u.pathname.indexOf('/api/') === 0) return;
  e.respondWith(fetch(req).then(function(r){
    if (r && r.ok) {
      const copie = r.clone();
      caches.open(CACHE).then(function(c){ c.put(req, copie); }).catch(function(){});
    }
    return r;
  }).catch(function(){ return caches.match(req); }));
});
