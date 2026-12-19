import { json, initDb } from '../_auth.js';
import { cache, preparer } from '../_pmu.js';

// Créateurs de contenu : la liste (lives.json) et, pour chacun, s'il est en direct sur TikTok.
// Ouvert à tous, sans inscription (le voyant « en live » doit se voir de partout).
// Un seul passage chez TikTok toutes les 3 minutes au plus, pour toute la liste (économie du quota Cloudflare).
// TikTok ne donne pas d'accès officiel : on lit sa page « live ». Si TikTok bloque, le voyant reste simplement éteint.
async function enDirect(pseudo) {
  // 19/12/2026 : la page « live » ne contient plus l'état du direct ; on lit le petit service de TikTok qui la remplit
  try {
    const r = await fetch(`https://www.tiktok.com/api-live/user/room/?aid=1988&sourceType=54&uniqueId=${encodeURIComponent(pseudo)}`, {
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'accept': 'application/json', 'accept-language': 'fr-FR,fr;q=0.9', 'referer': `https://www.tiktok.com/@${encodeURIComponent(pseudo)}/live` },
    });
    if (r.ok) {
      const d = await r.json();
      const st = d && d.data && ((d.data.liveRoom && d.data.liveRoom.status) || (d.data.user && d.data.user.status));
      if (st === 2) return true;
      if (d && d.data && (d.data.liveRoom || d.data.user)) return false;
    }
  } catch { /* on essaie la page */ }
  try {
    const r = await fetch(`https://www.tiktok.com/@${encodeURIComponent(pseudo)}/live`, {
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'accept-language': 'fr-FR,fr;q=0.9' },
      redirect: 'follow',
    });
    if (!r.ok) return false;
    const t = await r.text();
    const m = t.match(/"liveRoom"\s*:\s*\{[\s\S]{0,4000}?"status"\s*:\s*(\d+)/) || t.match(/"roomInfo"[\s\S]{0,4000}?"status"\s*:\s*(\d+)/);
    return !!(m && m[1] === '2');
  } catch { return false; }
}

export async function onRequestGet({ request, env }) {
  let liste = [];
  try { const r = await env.ASSETS.fetch(new URL('/lives.json', request.url)); liste = await r.json(); } catch { liste = []; }
  let enLive = {};
  if (env.DB) {
    try {
      await initDb(env.DB); await preparer(env.DB);
      enLive = await cache(env.DB, 'tiktok-createurs', 180, async () => {
        const res = await Promise.all(liste.map(p => enDirect(p.tiktok)));
        const o = {}; liste.forEach((p, i) => { if (res[i]) o[p.tiktok] = true; }); return o;
      }) || {};
    } catch { enLive = {}; }
  }
  const createurs = liste.map(p => ({ ...p, live: !!enLive[p.tiktok] }));
  return json({ createurs, enLive: createurs.filter(p => p.live).length });
}
