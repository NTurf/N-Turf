import { json, initDb, noDb } from '../../_auth.js';
import { initActeurs, TYPES, photosDe } from '../../_acteurs.js';

// Fiches préparées et mises en ligne par N-TURF (fichier data/acteurs.json, photos dans data/acteurs/<id>/)
async function statiques(env, request) {
  try { const d = await (await env.ASSETS.fetch(new URL('/data/acteurs.json', request.url))).json(); return (d.fiches || []).filter((f) => f.visible !== false); } catch (e) { return []; }
}

// Public : liste des fiches visibles d'une rubrique (?type=eleveur) ou une fiche (?id=12)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const q = new URL(request.url).searchParams;
  const S = await statiques(env, request);
  const hip = (q.get('hippo') || '').replace(/[^a-z0-9-]/g, '');
  if (hip) {
    const st = S.find((f) => f.type === 'hippodrome' && f.hippo === hip);
    if (st) return json({ fiche: st });
    const r = await env.DB.prepare("SELECT id, type, data, maj FROM acteurs_fiches WHERE type = 'hippodrome' AND visible = 1 AND masque = 0").all();
    const f = (r.results || []).find((x) => JSON.parse(x.data).hippo === hip);
    if (!f) return json({ fiche: null });
    return json({ fiche: { id: f.id, type: f.type, maj: f.maj, ...JSON.parse(f.data), photos: await photosDe(env.DB, f.id) } });
  }
  const sid = String(q.get('id') || '');
  if (sid && !/^\d+$/.test(sid)) {
    const st = S.find((f) => f.id === sid && f.type !== 'hippodrome');
    return st ? json({ fiche: st }) : json({ erreur: 'Cette fiche n\'existe pas ou n\'est pas publiée.' }, 404);
  }
  const id = parseInt(sid, 10);
  if (id) {
    const f = await env.DB.prepare('SELECT id, type, data, maj FROM acteurs_fiches WHERE id = ? AND visible = 1 AND masque = 0').bind(id).first();
    if (!f) return json({ erreur: 'Cette fiche n\'existe pas ou n\'est pas publiée.' }, 404);
    return json({ fiche: { id: f.id, type: f.type, maj: f.maj, ...JSON.parse(f.data), photos: await photosDe(env.DB, f.id) } });
  }
  const type = TYPES[q.get('type')] ? q.get('type') : null;
  const r = await env.DB.prepare("SELECT id, type, data FROM acteurs_fiches WHERE visible = 1 AND masque = 0 AND type <> 'hippodrome'" + (type ? ' AND type = ?' : '') + ' ORDER BY id')
    .bind(...(type ? [type] : [])).all();
  const fiches = S.filter((f) => f.type !== 'hippodrome' && (!type || f.type === type))
    .map((f) => ({ id: f.id, type: f.type, nom: f.nom, sousTitre: f.sousTitre, lieu: f.lieu, photo: (f.photos || [])[0] || null }));
  for (const f of r.results || []) {
    const d = JSON.parse(f.data);
    const ph = await photosDe(env.DB, f.id);
    fiches.push({ id: f.id, type: f.type, nom: d.nom, sousTitre: d.sousTitre, lieu: d.lieu, photo: ph[0] || null });
  }
  return json({ fiches });
}
