import { json, initDb, currentUser, lireContenu, ecrireContenu, noDb } from '../_auth.js';
import { preparer, detailCourse, trouverReunion, norm } from '../_pmu.js';
import { prog, programme, courseBrute, jourParis } from '../_jeu.js';
import { appliquerRegleCpc } from '../_cpc.js';
import { limitation } from '../_acces.js';
import { slug } from '../_annuaire.js';
import { infosCourse } from '../_chevaux.js';

// Mon algorithme course par course (01/01/2027, Bruno) : outil membres,
// inséré dans le course par course. Données et calibrages strictement
// séparés de l'algorithme Quinté+ (clé de calibrages propre, aucune donnée
// Quinté lue ici). Synthèse course par course du jour, partants réels et
// archives du site (an_partants, ch_fiches). Aucune provenance ni méthode
// publique : seulement la synthèse N-TURF déjà publiée et les faits de course.
const cleCalibrages = (uid) => 'outil-cpc-calibrages-' + uid;
const isoOk = (j) => /^\d{4}-\d{2}-\d{2}$/.test(j || '');

async function membre(env, request) {
  if (!env.DB) return { erreur: noDb() };
  await initDb(env.DB); await preparer(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return { erreur: json({ erreur: 'Connecte-toi avec ton compte membre pour ouvrir Mon algorithme course par course.' }, 403) };
  return { u, db: env.DB };
}

async function syntheseCpc(db, jour, reunions, R, Cn) {
  const fr = jour.slice(8, 10) + '/' + jour.slice(5, 7) + '/' + jour.slice(0, 4);
  for (const cle of ['cpc-' + jour, 'cpc', 'cpc_attente', 'cpc_prive-' + jour]) {
    let d = null;
    try { d = await lireContenu(db, cle); } catch (e) { d = null; }
    if (!d || d.date !== fr || !Array.isArray(d.reunions)) continue;
    try { appliquerRegleCpc(d); } catch (e) { /* déjà écrite */ }
    for (const re of d.reunions) {
      const pr = trouverReunion(reunions, norm(re.brut || re.hippodrome), re.nom);
      if (!pr || pr.numOfficiel !== R) continue;
      const c = (re.courses || []).find((x) => parseInt(String(x.course).replace(/\D/g, ''), 10) === Cn);
      if (c && Array.isArray(c.synthese) && c.synthese.length) {
        return { sel: c.synthese.slice(0, 8).map(Number), choix: (c.choix || []).map(Number), notes: (c.notes || []).map(Number) };
      }
    }
  }
  return null;
}

async function archives(db, jour, hippo, disc, distance, partants, piste) {
  const out = {};
  const noms = partants.map((p) => p.nom).filter(Boolean);
  try {
    if (noms.length) {
      const ph = noms.map(() => '?').join(',');
      const rows = ((await db.prepare(
        `SELECT cheval, COUNT(*) n, SUM(CASE WHEN place=1 THEN 1 ELSE 0 END) v,
                SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) pl,
                MIN(CASE WHEN rk>0 THEN rk END) rkMin, MAX(jour) dernier,
                SUM(CASE WHEN hippo=? THEN 1 ELSE 0 END) nHippo,
                SUM(CASE WHEN hippo=? AND place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) plHippo,
                SUM(CASE WHEN dist BETWEEN ? AND ? THEN 1 ELSE 0 END) nDist,
                SUM(CASE WHEN dist BETWEEN ? AND ? AND place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) plDist,
                SUM(CASE WHEN disc=? THEN 1 ELSE 0 END) nDisc,
                SUM(CASE WHEN disc=? AND place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) plDisc,
                SUM(CASE WHEN piste=? THEN 1 ELSE 0 END) nPiste,
                SUM(CASE WHEN piste=? AND place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) plPiste,
                SUM(CASE WHEN corde IS NOT NULL AND CAST(corde AS INTEGER) BETWEEN 1 AND 5 THEN 1 ELSE 0 END) nCordeIn,
                SUM(CASE WHEN corde IS NOT NULL AND CAST(corde AS INTEGER) BETWEEN 1 AND 5 AND place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) plCordeIn
         FROM an_partants WHERE cheval IN (${ph}) AND jour < ? AND place IS NOT NULL GROUP BY cheval`)
        .bind(hippo, hippo, (distance || 0) - 200, (distance || 0) + 200, (distance || 0) - 200, (distance || 0) + 200,
          disc, disc, piste || '', piste || '', ...noms, jour).all()).results || []);
      for (const r of rows) out[r.cheval] = { ...r };
      const fiches = ((await db.prepare(
        `SELECT nom, gains, courses, victoires FROM ch_fiches WHERE pays='FR' AND nom IN (${ph}) ORDER BY jour DESC`)
        .bind(...noms).all()).results || []);
      for (const f of fiches) {
        out[f.nom] = out[f.nom] || {};
        if (out[f.nom].gains === undefined) { out[f.nom].gains = f.gains; out[f.nom].coursesFiche = f.courses; out[f.nom].victoiresFiche = f.victoires; }
      }
    }
  } catch (e) { /* archives indisponibles : faits du jour seulement */ }
  // Forme driver/jockey et entraîneur, 90 derniers jours
  const forme = async (col, type, noms2) => {
    const map = {};
    try {
      const ids = [...new Set(noms2.filter(Boolean).map((n) => slug(type, n)))];
      if (!ids.length) return map;
      const depuis = new Date(Date.parse(jour + 'T12:00:00Z') - 90 * 86400000).toISOString().slice(0, 10);
      const ph = ids.map(() => '?').join(',');
      const rows = ((await db.prepare(
        `SELECT ${col} id, COUNT(*) n, SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) pl
         FROM an_partants WHERE ${col} IN (${ph}) AND jour >= ? AND jour < ? AND place IS NOT NULL GROUP BY ${col}`)
        .bind(...ids, depuis, jour).all()).results || []);
      for (const r of rows) map[r.id] = r;
    } catch (e) { /* sans forme inventée */ }
    return map;
  };
  const fMonte = await forme('monte', 'jockey', partants.map((p) => p.monte));
  const fEntr = await forme('entr', 'entraineur', partants.map((p) => p.entr));
  for (const p of partants) {
    const a = out[p.nom] || {};
    const fm = p.monte ? fMonte[slug('jockey', p.monte)] : null;
    const fe = p.entr ? fEntr[slug('entraineur', p.entr)] : null;
    p.arch = {
      courses: a.n || 0, victoires: a.v || 0, places: a.pl || 0, rkMin: a.rkMin || null,
      dernier: a.dernier || null, nHippo: a.nHippo || 0, plHippo: a.plHippo || 0,
      nDist: a.nDist || 0, plDist: a.plDist || 0, nDisc: a.nDisc || 0, plDisc: a.plDisc || 0,
      gains: a.gains || null, nPiste: a.nPiste || 0, plPiste: a.plPiste || 0, nCordeIn: a.nCordeIn || 0, plCordeIn: a.plCordeIn || 0,
      formeMonte: fm && fm.n >= 3 ? Math.round(100 * fm.pl / fm.n) : null,
      formeEntr: fe && fe.n >= 3 ? Math.round(100 * fe.pl / fe.n) : null,
    };
  }
}

export async function onRequestGet({ request, env }) {
  const { u, db, erreur } = await membre(env, request);
  if (erreur) return erreur;
  const q = new URL(request.url).searchParams;
  const jour = isoOk(q.get('jour')) ? q.get('jour') : jourParis();
  let p = null;
  try { p = await prog(db, jour); } catch (e) { return json({ erreur: 'Programme indisponible pour le moment.' }, 502); }
  const reunions = programme(p);
  let calibrages = null;
  try { calibrages = await lireContenu(db, cleCalibrages(u.id)); } catch (e) { /* aucun */ }
  if (!q.get('course')) return json({ jour, reunions, calibrages: (calibrages && calibrages.choix) || null });
  const R = +q.get('r'), Cn = +q.get('c');
  const b = courseBrute(p, R, Cn);
  if (!b) return json({ erreur: 'Course introuvable au programme.' }, 404);
  const det = await detailCourse(db, jour.slice(8, 10) + jour.slice(5, 7) + jour.slice(0, 4), R, b.c);
  const hippo = (b.reu.hippodrome && (b.reu.hippodrome.libelleCourt || b.reu.hippodrome.libelleLong)) || 'R' + R;
  let site = null;
  try { site = await syntheseCpc(db, jour, (p && p.programme && p.programme.reunions) || [], R, Cn); } catch (e) { site = null; }
  const lim = site ? await limitation(db, u, jour) : false;
  if (site && lim) site = { sel: site.sel.slice(0, 3), masques: Math.max(0, site.sel.length - 3), choix: [], notes: [] };
  const partants = (det.partants || []).filter((x) => !x.np);
  const piste = (() => { try { return infosCourse(b.c).piste || ''; } catch (e) { return ''; } })();
  await archives(db, jour, hippo, det.discipline || '', det.distance || 0, partants, piste);
  return json({
    jour, r: R, c: Cn, hippo, site,
    course: { libelle: det.libelle, heure: det.heure, discipline: det.discipline, distance: det.distance,
      specialite: det.specialite, allocation: det.allocation, corde: det.corde, piste, arrivee: det.arrivee || [] },
    partants,
    calibrages: (calibrages && calibrages.choix) || null,
  });
}

export async function onRequestPost({ request, env }) {
  const { u, db, erreur } = await membre(env, request);
  if (erreur) return erreur;
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande illisible.' }, 400); }
  if (!b || b.action !== 'calibrages' || !b.choix || typeof b.choix !== 'object') {
    return json({ erreur: 'Action inconnue.' }, 400);
  }
  const propre = {};
  for (const k of ['1', '2', '3']) {
    const c = b.choix[k];
    if (!c || typeof c !== 'object') continue;
    propre[k] = {
      criteres: (Array.isArray(c.criteres) ? c.criteres : []).map((x) => String(x).slice(0, 30)).slice(0, 25),
      nombre: Math.min(8, Math.max(1, parseInt(c.nombre, 10) || 3)),
    };
  }
  await ecrireContenu(db, cleCalibrages(u.id), { choix: propre });
  return json({ ok: true, calibrages: propre });
}
