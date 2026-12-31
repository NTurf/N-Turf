import { json, initDb, currentUser, lireContenu, ecrireContenu, noDb } from '../../_auth.js';
import { recalculerQuinte, enrichirQuinte, isoDe, initQuinte } from '../../_quinte.js';
import { completerCalculQuinte } from '../../_quinte_calcul.js';
import { jourParis } from '../../_jeu.js';

// Outil « Mon algorithme Quinté+ » (31/12/2026) : créé pour Bruno seul,
// le temps de le tester et de l'affiner avant une éventuelle publication
// aux membres. Administrateur strictement (compte Enthurf) : ni visiteur,
// ni membre lambda, aucun lien dans les menus publics. Les entrées du
// tableau Quinté ne sortent que par cette route réservée ; rien n'est
// ajouté aux pages publiques. Les calibrages Choix 1, 2 et 3 sont gardés
// sur le compte, retrouvés instantanément à la connexion.
const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const cleCalibrages = (uid) => 'outil-quinte-calibrages-' + uid;

async function adminSeul(env, request) {
  if (!env.DB) return { erreur: noDb() };
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u || u.role !== 'admin') return { erreur: json({ erreur: 'Réservé à Bruno pour le moment.' }, 403) };
  return { u };
}

// La saisie Quinté à tester : celle du jour, sinon celle de demain déjà
// basculée le soir, sinon la plus récente. Quinté seulement, jamais le
// course par course.
async function saisieATester(db) {
  const jour = jourParis();
  const candidates = [];
  for (const cle of ['quinte', 'quinte_attente']) {
    try {
      const d = await lireContenu(db, cle);
      if (d && isoDe(d.date)) candidates.push(d);
    } catch (e) { /* clé absente */ }
  }
  if (!candidates.length) return null;
  const aVenir = candidates.filter((d) => isoDe(d.date) >= jour)
    .sort((a, b) => isoDe(a.date).localeCompare(isoDe(b.date)));
  return aVenir[0] || candidates.sort((a, b) => isoDe(b.date).localeCompare(isoDe(a.date)))[0];
}

export async function onRequestGet({ request, env }) {
  const { u, erreur } = await adminSeul(env, request);
  if (erreur) return erreur;
  const db = env.DB;
  const saisie = await saisieATester(db);
  if (!saisie) return json({ erreur: 'Aucune saisie Quinté sur le site pour le moment.' }, 404);
  const d = JSON.parse(JSON.stringify(saisie));
  try { completerCalculQuinte(db, d); } catch (e) { /* saisie telle quelle */ }
  const marqueurs = recalculerQuinte(d);
  const iso = isoDe(d.date);
  await initQuinte(db);
  // Partants réels du jour (nom, ferrure, driver/jockey, entraîneur, cote) :
  // déjà enrichis sur le site, sinon enrichissement comme à la publication.
  let course = null, chevaux = [];
  try {
    const r = await db.prepare('SELECT data FROM quinte_prive WHERE date = ?').bind(iso).first();
    const prive = r ? JSON.parse(r.data) : null;
    if (prive && prive.course && (prive.chevaux || []).some((x) => x.nom)) {
      course = prive.course; chevaux = prive.chevaux;
    }
  } catch (e) { /* pas encore enrichi */ }
  if (!chevaux.length) {
    try {
      const copie = JSON.parse(JSON.stringify(d));
      const { prive } = await enrichirQuinte(db, copie);
      if (prive && prive.course) { course = prive.course; chevaux = prive.chevaux || []; }
    } catch (e) { /* programme pas encore là : tableau seul */ }
  }
  if (!chevaux.length) {
    chevaux = (d.cotes || []).map((x) => ({ n: x.n, cote: x.cote }));
  }
  // Archive pour le testeur de rangs : classements, arrivée et rapports des
  // Quinté déjà courus et absorbés sur le site. Rien d'inventé : une course
  // sans arrivée ou sans classement n'entre pas dans le test.
  let archive = [];
  try {
    const rows = ((await db.prepare('SELECT date, data FROM quinte_prive ORDER BY date').all()).results) || [];
    for (const r of rows) {
      let p; try { p = JSON.parse(r.data); } catch (e) { continue; }
      const s = (p && p.saisie) || {};
      const arrivee = nums(p && p.arrivee).length ? nums(p.arrivee) : nums(s.arrivee);
      if (arrivee.length < 3) continue;
      const ap = s.approches || {};
      archive.push({
        date: r.date,
        synthese: nums(s.synthese), pondere: nums(s.pondere), perso: nums(s.perso),
        tcr: nums(ap.TCR && ap.TCR.selection), algo: nums(ap.ALGO && ap.ALGO.selection),
        arrivee: arrivee.slice(0, 5),
        rapports: (p && p.rapports) || s.rapports || {},
      });
    }
  } catch (e) { archive = []; }
  let calibrages = null;
  try { calibrages = await lireContenu(db, cleCalibrages(u.id)); } catch (e) { /* aucun calibrage gardé */ }
  return json({
    jour: iso,
    dateAffichee: d.date,
    course,
    synthese: nums(d.synthese),
    pondere: nums(d.pondere),
    perso: nums(d.perso),
    lignes: { A: nums(d.lignes && d.lignes.A), B: nums(d.lignes && d.lignes.B),
      C: nums(d.lignes && d.lignes.C), D: nums(d.lignes && d.lignes.D) },
    approches: {
      tcr: nums(d.approches && d.approches.TCR && d.approches.TCR.selection),
      algo: nums(d.approches && d.approches.ALGO && d.approches.ALGO.selection),
    },
    citations: marqueurs.citations,
    frequences: marqueurs.frequences,
    communs: { ab: marqueurs.ab.communs, abRang4: marqueurs.ab.rang4,
      cd: marqueurs.cd.communs, cdRang4: marqueurs.cd.rang4 },
    driver: marqueurs.driver || null,
    chevaux: chevaux.filter((x) => x && x.n > 0).map((x) => ({
      n: x.n, nom: x.nom || '', np: !!x.np, cote: x.cote || null,
      monte: x.monte || '', entr: x.entr || '', fer: x.fer || '',
      musique: x.musique || '', courses: x.courses || null,
      victoires: x.victoires || null, places: x.places || null,
    })),
    archive,
    calibrages: (calibrages && calibrages.choix) || null,
  });
}

export async function onRequestPost({ request, env }) {
  const { u, erreur } = await adminSeul(env, request);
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
      criteres: (Array.isArray(c.criteres) ? c.criteres : [])
        .map((x) => String(x).slice(0, 30)).slice(0, 20),
      nombre: Math.min(8, Math.max(1, parseInt(c.nombre, 10) || 3)),
      source: ['synthese', 'pondere', 'perso', 'tcr', 'algo'].includes(c.source) ? c.source : 'synthese',
      rangs: nums(c.rangs).filter((n) => n <= 12).slice(0, 12),
      croisements: (Array.isArray(c.croisements) ? c.croisements : [])
        .filter((x) => ['tcr', 'algo', 'perso', 'synthese', 'pondere'].includes(x)).slice(0, 5),
      lignes: (Array.isArray(c.lignes) ? c.lignes : [])
        .filter((x) => ['A', 'B', 'C', 'D', 'pondere', 'synthese'].includes(x)).slice(0, 6),
      colonnes: nums(c.colonnes).filter((n) => n >= 1 && n <= 8).slice(0, 8),
    };
  }
  await ecrireContenu(env.DB, cleCalibrages(u.id), { choix: propre });
  return json({ ok: true, calibrages: propre });
}
