// Décodage rapide d'une image enregistrée en base64 (04/12/2026).
// Uint8Array.from(atob(...), fn) appelait une fonction par octet : ~130 ms de calcul pour une page de 1 Mo,
// au-delà de ce que Cloudflare accorde à une requête → image cassée. La boucle simple prend ~6 ms.
export function octets(b64) {
  const s = atob(String(b64 || '').replace(/^data:[^,]*,/, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
// Cache de Cloudflare (par adresse exacte, ?v= compris) : l'image n'est décodée qu'une fois
export async function depuisCache(request) {
  try { return await caches.default.match(new Request(request.url)); } catch (e) { return null; }
}
export function mettreEnCache(ctx, request, bin) {
  try {
    const r = new Response(bin, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=604800' } });
    const p = caches.default.put(new Request(request.url), r);
    if (ctx && ctx.waitUntil) ctx.waitUntil(p);
  } catch (e) { /* pas de cache : tant pis */ }
}
