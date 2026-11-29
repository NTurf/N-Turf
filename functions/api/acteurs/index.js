import { json, initDb, noDb } from '../../_auth.js';
import { initActeurs, TYPES, photosDe } from '../../_acteurs.js';

// Public : liste des fiches visibles d'une rubrique (?type=eleveur) ou une fiche (?id=12)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const q = new URL(request.url).searchParams;
  const id = parseInt(q.get('id'), 10);
  if (id) {
    const f = await env.DB.prepare('SELECT id, type, data, maj FROM acteurs_fiches WHERE id = ? AND visible = 1 AND masque = 0').bind(id).first();
    if (!f) return json({ erreur: 'Cette fiche n\'existe pas ou n\'est pas publiée.' }, 404);
    return json({ fiche: { id: f.id, type: f.type, maj: f.maj, ...JSON.parse(f.data), photos: await photosDe(env.DB, f.id) } });
  }
  const type = TYPES[q.get('type')] ? q.get('type') : null;
  const r = await env.DB.prepare('SELECT id, type, data FROM acteurs_fiches WHERE visible = 1 AND masque = 0' + (type ? ' AND type = ?' : '') + ' ORDER BY id')
    .bind(...(type ? [type] : [])).all();
  const fiches = [];
  for (const f of r.results || []) {
    const d = JSON.parse(f.data);
    const ph = await photosDe(env.DB, f.id);
    fiches.push({ id: f.id, type: f.type, nom: d.nom, sousTitre: d.sousTitre, lieu: d.lieu, photo: ph[0] || null });
  }
  return json({ fiches });
}
