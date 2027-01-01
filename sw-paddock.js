// Service worker Paddock, version 20270101paddock : nouvelle identité d'installation,
// nom Paddock, icône distincte. Aucun ancien cache TA-GA-DADA n'est gardé.
self.addEventListener('install', function(){ self.skipWaiting(); });
self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(noms){
    return Promise.all(noms.map(function(nom){ return caches.delete(nom); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch', function(){ /* tout passe directement par le réseau */ });
