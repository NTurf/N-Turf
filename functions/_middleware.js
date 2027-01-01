// N-TURF d'un côté, Paddock de l'autre (Bruno, 31/12/2026).
// - n-turf.net reste N-TURF seul, avec son accueil et son icône.
// - paddock.n-turf.net, dès que l'adresse sera créée dans Cloudflare,
//   servira Paddock seul à sa racine, avec son manifeste et son icône.
// En attendant la création de l'adresse, ce réglage ne change rien sur
// n-turf.net : l'onglet Paddock continue vers /paddock, qui répond.
// L'ancienne adresse n-turf.pages.dev renvoie vers n-turf.net (même page,
// même chemin). Les versions de test (xxxx.n-turf.pages.dev) ne sont pas
// concernées.
const MANIFESTE_PADDOCK_RACINE = {
  background_color: '#ffffff',
  categories: ['entertainment', 'sports', 'social'],
  description: 'Paddock, le fil visuel du monde hippique chez N-TURF : vidéos et photos des membres, des pronostiqueurs et des professionnels, trot et galop.',
  dir: 'ltr',
  display: 'standalone',
  display_override: ['standalone', 'minimal-ui'],
  icons: [
    { src: '/icone-paddock/192.png?v=20270101paddock2', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icone-paddock/512.png?v=20270101paddock2', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icone-paddock/192-masque.png?v=20270101paddock2', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: '/icone-paddock/512-masque.png?v=20270101paddock2', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  id: '/',
  lang: 'fr',
  name: 'Paddock',
  orientation: 'portrait',
  scope: '/',
  short_name: 'Paddock',
  start_url: '/',
  theme_color: '#ffffff',
  prefer_related_applications: false,
};

const MANIFESTE_RACING_LIFE_RACINE = {
  background_color: '#FFFFFF',
  categories: ['entertainment', 'sports', 'social'],
  description: 'Racing Life chez N-TURF : le jeu du propriétaire virtuel, trot et galop, aucun argent réel.',
  dir: 'ltr',
  display: 'standalone',
  display_override: ['standalone', 'minimal-ui'],
  icons: [
    { src: '/icone-racing-life/192.png?v=20270101design3', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icone-racing-life/512.png?v=20270101design3', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icone-racing-life/192-masque.png?v=20270101design3', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: '/icone-racing-life/512-masque.png?v=20270101design3', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  id: '/',
  lang: 'fr',
  name: 'Racing Life',
  orientation: 'portrait',
  prefer_related_applications: false,
  handle_links: 'not-preferred',
  scope: '/',
  short_name: 'Racing Life',
  start_url: '/',
  theme_color: '#2F8F5B',
};

export async function onRequest({ request, next, env }) {
  const u = new URL(request.url);
  if (u.hostname === 'n-turf.pages.dev') {
    u.hostname = 'n-turf.net';
    return Response.redirect(u.toString(), request.method === 'GET' || request.method === 'HEAD' ? 301 : 308);
  }
  if (u.hostname === 'paddock.n-turf.net') {
    if (u.pathname === '/manifest-paddock.webmanifest' || u.pathname === '/manifest-ta-ga-dada.webmanifest') {
      return new Response(JSON.stringify(MANIFESTE_PADDOCK_RACINE), {
        headers: {
          'content-type': 'application/manifest+json; charset=utf-8',
          'cache-control': 'no-store, must-revalidate',
        },
      });
    }
    if (u.pathname === '/' || u.pathname === '/paddock' || u.pathname === '/paddock.html') {
      if (env && env.ASSETS) {
        return env.ASSETS.fetch(new Request(new URL('/paddock', u.origin), request));
      }
      return next();
    }
  }
  if (u.hostname === 'racing-life.n-turf.net') {
    if (u.pathname === '/manifest-racing-life.webmanifest') {
      return new Response(JSON.stringify(MANIFESTE_RACING_LIFE_RACINE), {
        headers: {
          'content-type': 'application/manifest+json; charset=utf-8',
          'cache-control': 'no-store, must-revalidate',
        },
      });
    }
    if (u.pathname === '/' || u.pathname === '/racing-life' || u.pathname === '/racing-life.html') {
      if (env && env.ASSETS) {
        return env.ASSETS.fetch(new Request(new URL('/racing-life', u.origin), request));
      }
      return next();
    }
  }
  return next();
}
