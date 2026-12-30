import { json, initDb, noDb } from '../../_auth.js';
import { initActeurs, TYPES, photosPubliques, legendesCheval, annuaireListe, nomComparable, journeesPropres } from '../../_acteurs.js';
import { fraisChevaux } from '../../_annuaire.js';
import { prepVideosVitrine, mediasContexte } from '../../_videos_vitrine.js';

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
  const photos = await photosPubliques(env.DB, f);
  // Mention sobre tant que la fiche n'a ni photo ni présentation (aucun texte inventé)
  const enPreparation = (!photos.length && !String(f.data.presentation || '').trim()) ? 1 : 0;
  const { journeeAttente, ...pub } = f.data; // journées en attente de validation : jamais publiques
  const legendes = { ...(pub.legendes || {}), ...(await legendesCheval(env.DB, f.id)) };
  // Vidéos et photos envoyées directement depuis le téléphone, validées par Bruno
  let medias = [];
  try { await prepVideosVitrine(env.DB); medias = await mediasContexte(env.DB, 'coulisses', f.id); } catch (e) { /* table pas encore là */ }
  // auteurUserId : le compte du professionnel quand il a repris sa fiche,
  // pour le bouton Suivre de TA-GA-DADA (30/12/2026, Bruno). Une fiche
  // préparée par N-TURF sans compte derrière n'a pas de bouton Suivre.
  return { id: f.id, type: f.type, maj: f.maj, auteurUserId: f.user_id || null, ...pub, legendes, journees: journeesPropres(pub.journees), enPreparation, photos, medias };
}
function statiquePublique(f) {
  const photos = f.photos || [];
  return { ...f, enPreparation: (!photos.length && !String(f.presentation || '').trim()) ? 1 : 0 };
}
// Doublons publics (25/12/2026, Bruno : deux fiches A. Foulon impossibles à nettoyer à la main) :
// même nom comparable + même type = une seule fiche montrée au public, la plus complète.
// L'autre n'est ni supprimée ni modifiée : elle reste en base et visible dans l'Administration.
function completude(d, photos) {
  const lignes = (t) => String(t || '').split('\n').filter((x) => x.trim()).length;
  return (photos || []).length * 100
    + Math.min(String(d.presentation || '').trim().length, 1000) / 10
    + Math.min(String(d.mot || '').trim().length, 600) / 20
    + lignes(d.chevaux) * 15
    + ((d.tableau && d.tableau.rows) ? d.tableau.rows.length * 15 : 0)
    + (d.vedette ? 30 : 0) + (d.vedetteTexte ? 10 : 0)
    + (d.lieu ? 10 : 0) + (d.contact ? 20 : 0) + (d.annonces ? 20 : 0)
    + (annuaireListe(d.annuaire).length ? 10 : 0);
}
async function candidatsPublics(env, S) {
  const L = [];
  for (const f of S.filter((x) => x.type !== 'hippodrome')) {
    L.push({ id: f.id, type: f.type, data: f, photos: f.photos || [], statique: f,
      cle: f.type + '|' + nomComparable(f.nom), score: completude(f, f.photos || []) });
  }
  const r = await env.DB.prepare("SELECT id, type, data, maj, user_id FROM acteurs_fiches WHERE visible = 1 AND masque = 0 AND type <> 'hippodrome' ORDER BY id").all();
  for (const f of r.results || []) {
    const e = enrichir(f), photos = await photosPubliques(env.DB, e);
    L.push({ id: f.id, type: f.type, data: e.data, photos, brut: f,
      cle: f.type + '|' + nomComparable(e.data.nom), score: completude(e.data, photos) + (f.user_id ? 5 : 0) });
  }
  return L;
}
function gagnants(L) {
  const par = new Map(), ordre = [];
  for (const c of L) {
    if (!par.has(c.cle)) { par.set(c.cle, c); ordre.push(c.cle); }
    else if (c.score > par.get(c.cle).score) par.set(c.cle, c);
  }
  return ordre.map((k) => par.get(k));
}
async function servirCandidat(env, c) {
  return c.statique ? statiquePublique(c.statique) : publique(env, c.brut);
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
    if (sid0) { const L = S.filter((f) => f.type !== 'hippodrome').map((f) => ({ id: f.id, type: f.type, statique: f, cle: f.type + '|' + nomComparable(f.nom), score: completude(f, f.photos || []) })); const c = L.find((x) => String(x.id) === sid0); const g = c && gagnants(L).find((x) => x.cle === c.cle); return g ? json({ fiche: await avecFrais(env, statiquePublique(g.statique)) }) : json({ erreur: 'Fiche indisponible pour le moment.' }, 503); }
    const L = S.filter((f) => f.type !== 'hippodrome').map((f) => ({ id: f.id, type: f.type, data: f, photos: f.photos || [], cle: f.type + '|' + nomComparable(f.nom), score: completude(f, f.photos || []) })); return json({ fiches: gagnants(L).filter((c) => !t0 || c.type === t0).map((c) => ({ id: c.id, type: c.type, nom: c.data.nom, sousTitre: c.data.sousTitre, lieu: c.data.lieu, metier: c.data.metier || null, pays: c.data.pays || 'FR', photo: c.photos[0] || null })) });
  }
  const hip = (q.get('hippo') || '').replace(/[^a-z0-9-]/g, '');
  if (hip) {
    const st = S.find((f) => f.type === 'hippodrome' && f.hippo === hip);
    if (st) return json({ fiche: st });
    const r = await env.DB.prepare("SELECT id, type, data, maj, user_id FROM acteurs_fiches WHERE type = 'hippodrome' AND visible = 1 AND masque = 0").all();
    const f = (r.results || []).find((x) => JSON.parse(x.data).hippo === hip);
    if (!f) return json({ fiche: null });
    return json({ fiche: await publique(env, f) });
  }
  const sid = String(q.get('id') || '');
  const L = await candidatsPublics(env, S);
  const G = gagnants(L);
  const gagnantDe = (c) => c && G.find((x) => x.cle === c.cle);
  if (sid && !/^\d+$/.test(sid)) {
    const c = L.find((x) => String(x.id) === sid) || L.find((x) => x.data && x.data.source === sid.replace(/[^a-z0-9-]/g, ''));
    const g = gagnantDe(c);
    if (g) return json({ fiche: await avecFrais(env, await servirCandidat(env, g)) });
    return json({ erreur: 'Cette fiche n\'existe pas ou n\'est pas publiée.' }, 404);
  }
  const id = parseInt(sid, 10);
  if (id) {
    const g = gagnantDe(L.find((x) => x.id === id));
    if (!g) return json({ erreur: 'Cette fiche n\'existe pas ou n\'est pas publiée.' }, 404);
    return json({ fiche: await avecFrais(env, await servirCandidat(env, g)) });
  }
  const type = TYPES[q.get('type')] ? q.get('type') : null;
  const fiches = G.filter((c) => !type || c.type === type)
    .map((c) => ({ id: c.id, type: c.type, nom: c.data.nom, sousTitre: c.data.sousTitre, lieu: c.data.lieu, metier: c.data.metier || null, pays: c.data.pays || 'FR', photo: c.photos[0] || null }));
  return json({ fiches });
}
