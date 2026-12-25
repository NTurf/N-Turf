import { json, initDb, noDb } from '../../_auth.js';
import { initActeurs, TYPES, photosDe, photosPubliques, annuaireListe } from '../../_acteurs.js';
import { fraisChevaux } from '../../_annuaire.js';

// Fraîcheur des chevaux d'une fiche pro (25/12/2026, Bruno : fiche de Régis Le Vexier pas à jour) :
// le tableau collé depuis Excel et la liste des chevaux sont figés à leur saisie ; on y ajoute, à la
// consultation, dernière course, gains, musique et prochain départ lus dans les données du site.
function nomsFiche(f) {
  const noms = [];
  if (f.vedette) noms.push(f.vedette);
  if (f.chevaux) noms.push(...String(f.chevaux).split('\n'));
  if (f.tableau && Array.isArray(f.tableau.rows)) {
    const cols = f.tableau.cols || [];
    let i = cols.findIndex((c) => /nom|cheval/i.test(String(c || ''))); if (i < 0) i = 0;
    for (const r of f.tableau.rows) if (Array.isArray(r) && r[i]) noms.push(r[i]);
  }
  return noms.map((n) => String(n || '').trim()).filter(Boolean);
}
async function avecFrais(env, fiche) {
  if (!fiche) return fiche;
  try { const frais = await fraisChevaux(env.DB, nomsFiche(fiche)); if (Object.keys(frais).length) fiche.frais = frais; } catch (e) { /* à la prochaine visite */ }
  return fiche;
}

// Fiches préparées et mises en ligne par N-TURF (fichier data/acteurs.json, photos dans data/acteurs/<id>/)
// (une fiche reprise par le pro sur son compte n'est plus servie depuis le fichier : c'est celle de la base qui compte)
let TOUS = {};
async function statiques(env, request) {
  let L = []; TOUS = {};
  try { const d = await (await env.ASSETS.fetch(new URL('/data/acteurs.json', request.url))).json(); (d.fiches || []).forEach((f) => { TOUS[f.id] = f; }); L = (d.fiches || []).filter((f) => f.visible !== false); } catch (e) { return []; }
  // base indisponible (ex. quota du jour dépassé) : les fiches préparées par N-TURF restent servies
  let r = {}; try { r = await env.DB.prepare("SELECT data FROM acteurs_fiches WHERE data LIKE '%\"source\"%'").all(); } catch (e) { r = {}; }
  const repris = new Set((r.results || []).map((x) => { try { return JSON.parse(x.data).source; } catch (e) { return null; } }).filter(Boolean));
  return L.filter((f) => !repris.has(f.id));
}

// Fiche de la base : les photos que N-TURF ajoute dans le fichier (data/acteurs/<id>/) restent servies après la reprise par le pro
function enrichir(f) {
  const d = JSON.parse(f.data), st = d.source && TOUS[d.source];
  d.annuaire = annuaireListe(d.annuaire);
  if (st) { d.photosFixes = (st.photos || []).filter((x) => typeof x === 'string'); if (st.legendes) d.legendes = Object.assign({}, st.legendes, d.legendes || {}); }
  return { ...f, data: d };
}
async function publique(env, f0) {
  const f = enrichir(f0);
  return { id: f.id, type: f.type, maj: f.maj, ...f.data, photos: await photosPubliques(env.DB, f) };
}

// Public : liste des fiches visibles d'une rubrique (?type=eleveur) ou une fiche (?id=12)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  let baseOk = true; try { await initDb(env.DB); await initActeurs(env.DB); } catch (e) { baseOk = false; }
  const q = new URL(request.url).searchParams;
  const S = await statiques(env, request);
  if (!baseOk) {
    // la base ne répond pas : on sert au moins les fiches du fichier (data/acteurs.json)
    const hip0 = (q.get('hippo') || '').replace(/[^a-z0-9-]/g, ''), sid0 = String(q.get('id') || ''), t0 = TYPES[q.get('type')] ? q.get('type') : null;
    if (hip0) return json({ fiche: S.find((f) => f.type === 'hippodrome' && f.hippo === hip0) || null });
    if (sid0) { const st = S.find((f) => f.id === sid0); return st ? json({ fiche: await avecFrais(env, st) }) : json({ erreur: 'Fiche indisponible pour le moment.' }, 503); }
    return json({ fiches: S.filter((f) => f.type !== 'hippodrome' && (!t0 || f.type === t0)).map((f) => ({ id: f.id, type: f.type, nom: f.nom, sousTitre: f.sousTitre, lieu: f.lieu, metier: f.metier || null, pays: f.pays || 'FR', photo: (f.photos || [])[0] || null })) });
  }
  const hip = (q.get('hippo') || '').replace(/[^a-z0-9-]/g, '');
  if (hip) {
    const st = S.find((f) => f.type === 'hippodrome' && f.hippo === hip);
    if (st) return json({ fiche: st });
    const r = await env.DB.prepare("SELECT id, type, data, maj FROM acteurs_fiches WHERE type = 'hippodrome' AND visible = 1 AND masque = 0").all();
    const f = (r.results || []).find((x) => JSON.parse(x.data).hippo === hip);
    if (!f) return json({ fiche: null });
    return json({ fiche: await publique(env, f) });
  }
  const sid = String(q.get('id') || '');
  if (sid && !/^\d+$/.test(sid)) {
    const st = S.find((f) => f.id === sid && f.type !== 'hippodrome');
    if (st) return json({ fiche: await avecFrais(env, st) });
    // fiche reprise par le pro : l'ancien lien (?id=benoit-travert) mène à sa fiche à lui
    const r = await env.DB.prepare("SELECT id, type, data, maj FROM acteurs_fiches WHERE visible = 1 AND masque = 0 AND data LIKE ?").bind('%"source":"' + sid.replace(/[^a-z0-9-]/g, '') + '"%').first();
    if (r) return json({ fiche: await avecFrais(env, await publique(env, r)) });
    return json({ erreur: 'Cette fiche n\'existe pas ou n\'est pas publiée.' }, 404);
  }
  const id = parseInt(sid, 10);
  if (id) {
    const f = await env.DB.prepare('SELECT id, type, data, maj FROM acteurs_fiches WHERE id = ? AND visible = 1 AND masque = 0').bind(id).first();
    if (!f) return json({ erreur: 'Cette fiche n\'existe pas ou n\'est pas publiée.' }, 404);
    return json({ fiche: await avecFrais(env, await publique(env, f)) });
  }
  const type = TYPES[q.get('type')] ? q.get('type') : null;
  const r = await env.DB.prepare("SELECT id, type, data FROM acteurs_fiches WHERE visible = 1 AND masque = 0 AND type <> 'hippodrome'" + (type ? ' AND type = ?' : '') + ' ORDER BY id')
    .bind(...(type ? [type] : [])).all();
  const fiches = S.filter((f) => f.type !== 'hippodrome' && (!type || f.type === type))
    .map((f) => ({ id: f.id, type: f.type, nom: f.nom, sousTitre: f.sousTitre, lieu: f.lieu, metier: f.metier || null, pays: f.pays || 'FR', photo: (f.photos || [])[0] || null }));
  for (const f of r.results || []) {
    const e = enrichir(f), d = e.data;
    const ph = await photosPubliques(env.DB, e);
    fiches.push({ id: f.id, type: f.type, nom: d.nom, sousTitre: d.sousTitre, lieu: d.lieu, metier: d.metier || null, pays: d.pays || 'FR', photo: ph[0] || null });
  }
  return json({ fiches });
}
