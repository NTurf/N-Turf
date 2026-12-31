// Ancienne adresse du fil (31/12/2026, Bruno) : N-TURF d'abord.
// L'ancienne icône déjà installée démarrait sur
// /ta-ga-dada?source=application (avec ou sans v=...) : elle doit rouvrir
// l'accueil N-TURF automatiquement, sans choix ni geste du membre.
// Un lien volontaire vers l'ancien fil, sans ce paramètre de départ,
// continue vers Paddock, qui reste choisi volontairement.
export async function onRequest({ request }) {
  const u = new URL(request.url);
  const headers = { 'Cache-Control': 'no-store, must-revalidate' };
  if (u.searchParams.get('source') === 'application') {
    return new Response(null, {
      status: 302,
      headers: { ...headers, Location: u.origin + '/?source=application' },
    });
  }
  const dest = new URL('/paddock', u.origin);
  for (const [cle, valeur] of u.searchParams) {
    if (cle !== 'source' && cle !== 'v') dest.searchParams.set(cle, valeur);
  }
  return new Response(null, {
    status: 302,
    headers: { ...headers, Location: dest.toString() },
  });
}
