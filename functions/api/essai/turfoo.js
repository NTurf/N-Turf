// ESSAI (06/12/2026) : le site peut-il lire la page « presse » de Turfoo depuis Cloudflare ?
// Lecture seule, au plus une fois toutes les 10 minutes (cache D1). À retirer une fois l'essai fait.
import { cache } from '../../_pmu.js';
export async function onRequestGet({ env, request }) {
  const u = new URL(request.url);
  const SRC = { turfoo: 'https://www.turfoo.fr/pronostics-pmu/tierce/presse/', statsq: 'https://stats-quinte.com/presse-quinte/' };
  const s = SRC[u.searchParams.get('s')] ? u.searchParams.get('s') : 'turfoo';
  const url = SRC[s];
  try {
    const res = await cache(env.DB, 'essai-presse-' + s + '-' + (u.searchParams.get('k') || '1'), 600, async () => {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36', 'accept': 'text/html', 'accept-language': 'fr-FR,fr' }, signal: AbortSignal.timeout(10000) });
      const t = await r.text();
      return { statut: r.status, taille: t.length, html: t.slice(0, 400000) };
    });
    const t = res.html || '';
    const texte = t.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const i = texte.search(/Paris[- ]Turf|Equidia|Le Parisien|Tierc[ée] Magazine|Ouest[- ]France|Bilto/i);
    return Response.json({ source: s, statut: res.statut, taille: res.taille, extrait: texte.slice(Math.max(0, i - 1500), i + 2500) }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) { return Response.json({ erreur: String(e) }); }
}
