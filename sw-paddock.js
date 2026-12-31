// Service worker propre à Paddock (Bruno, 31/12/2026) : il ne couvre que
// l'enveloppe Paddock, pour que le téléphone puisse l'enregistrer à part de
// N-TURF, avec sa propre icône. Il ne garde rien en mémoire : le contenu est
// toujours celui du site, à jour.
self.addEventListener('install', function(){ self.skipWaiting(); });
self.addEventListener('activate', function(e){ e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function(){ /* tout passe directement par le réseau */ });
