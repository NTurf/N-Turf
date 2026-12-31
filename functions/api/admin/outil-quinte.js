import { json, initDb, currentUser, lireContenu, ecrireContenu, noDb } from '../../_auth.js';
import { recalculerQuinte, enrichirQuinte, isoDe, initQuinte } from '../../_quinte.js';
import { completerCalculQuinte } from '../../_quinte_calcul.js';
import { jourParis } from '../../_jeu.js';

// Outil « Mon algorithme Quinté+ » (31/12/2026) : en test, aucun lien
// dans les menus publics, page noindex. Accès : administrateur (compte
// Enthurf), ou lien d'invitation accordé par Bruno (Hervé, pour tester).
// Seule l'empreinte SHA-256 du lien est ici, jamais le lien lui-même :
// Bruno révoque l'accès en changeant cette empreinte. Sans lien valide,
// visiteur et membre lambda sont refusés. Les entrées du tableau Quinté
// ne sortent que par cette route réservée ; rien n'est ajouté aux pages
// publiques. Calibrages gardés par compte, l'invité a les siens à part.
const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const cleCalibrages = (uid) => 'outil-quinte-calibrages-' + uid;
// Design de la page (31/12/2026) : brouillon visible par Bruno seul,
// design publié et validé gardé sur le serveur, vu par les invités et
// repris tel quel sur la future page membres. L'outil n'est pas publié
// aux membres pour autant.
const CLE_DESIGN_BROUILLON = 'outil-quinte-design-brouillon';
const CLE_DESIGN_PUBLIE = 'outil-quinte-design-publie';
const COULEURS_DESIGN = ['fond', 'carte', 'texte', 'marine', 'entete', 'tableau', 'dore', 'encadre', 'resultat'];
function designPropre(d) {
  if (!d || typeof d !== 'object') return null;
  const propre = {};
  for (const k of COULEURS_DESIGN) {
    // « resultat » est arrivé avec le mode clic (31/12/2026) : un design
    // déjà enregistré sans lui reste valable, fond du résultat en blanc.
    if (k === 'resultat' && !d[k]) { propre[k] = '#ffffff'; continue; }
    if (!/^#[0-9a-f]{6}$/i.test(String(d[k] || ''))) return null;
    propre[k] = String(d[k]).toLowerCase();
  }
  const borne = (v, min, max, defaut) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : defaut;
  };
  propre.taille = borne(d.taille, 10, 16, 11.5);
  propre.douceur = borne(d.douceur, 0, 80, 0);
  propre.bord = borne(d.bord, 0, 3, 1);
  propre.espace = borne(d.espace, 0, 10, 3);
  propre.coin = borne(d.coin, 0, 8, 0);
  return propre;
}

const EMPREINTE_LIEN_INVITE = '77449c626d8234d58074338ee9f19f28702acc5d6748d84fd0b3c7b38b8282ae';

async function lienInviteValide(request) {
  const acces = new URL(request.url).searchParams.get('acces') || '';
  if (acces.length < 32) return false;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(acces));
  const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex === EMPREINTE_LIEN_INVITE;
}

async function adminSeul(env, request) {
  if (!env.DB) return { erreur: noDb() };
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (u && u.role === 'admin') return { u };
  if (await lienInviteValide(request)) return { u: { id: 'invite-herve', role: 'invite' } };
  return { erreur: json({ erreur: 'Outil en test, accès sur invitation de Bruno seulement.' }, 403) };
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
  let course = null, chevaux = [], marqueursPrive = null;
  try {
    const r = await db.prepare('SELECT data FROM quinte_prive WHERE date = ?').bind(iso).first();
    const prive = r ? JSON.parse(r.data) : null;
    if (prive && prive.course && (prive.chevaux || []).some((x) => x.nom)) {
      course = prive.course; chevaux = prive.chevaux; marqueursPrive = prive.marqueurs || null;
    }
  } catch (e) { /* pas encore enrichi */ }
  if (!chevaux.length) {
    try {
      const copie = JSON.parse(JSON.stringify(d));
      const { prive } = await enrichirQuinte(db, copie);
      if (prive && prive.course) { course = prive.course; chevaux = prive.chevaux || []; marqueursPrive = prive.marqueurs || null; }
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
  const estAdmin = u.role === 'admin';
  let designPublie = null, designBrouillon = null;
  try { designPublie = designPropre(await lireContenu(db, CLE_DESIGN_PUBLIE)); } catch (e) { /* pas encore publié */ }
  if (estAdmin) {
    try { designBrouillon = designPropre(await lireContenu(db, CLE_DESIGN_BROUILLON)); } catch (e) { /* aucun brouillon */ }
  }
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
    driver: (marqueursPrive && marqueursPrive.driver) || marqueurs.driver || null,
    chevaux: chevaux.filter((x) => x && x.n > 0).map((x) => ({
      n: x.n, nom: x.nom || '', np: !!x.np, cote: x.cote || null,
      monte: x.monte || '', entr: x.entr || '', fer: x.fer || '',
      musique: x.musique || '', courses: x.courses || null,
      victoires: x.victoires || null, places: x.places || null,
    })),
    archive,
    calibrages: (calibrages && calibrages.choix) || null,
    estAdmin,
    designPublie,
    designBrouillon,
  });
}

export async function onRequestPost({ request, env }) {
  const { u, erreur } = await adminSeul(env, request);
  if (erreur) return erreur;
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande illisible.' }, 400); }
  if (b && b.action === 'design') {
    // Réglages design : Bruno administrateur seulement, jamais le lien
    // d'invitation. Brouillon pour lui seul, ou design publié et validé
    // gardé sur le serveur pour la future page membres.
    if (u.role !== 'admin') {
      return json({ erreur: 'Réglages design réservés à Bruno.' }, 403);
    }
    const design = designPropre(b.design);
    if (!design || !['brouillon', 'publie'].includes(b.etat)) {
      return json({ erreur: 'Design illisible.' }, 400);
    }
    if (b.etat === 'publie') {
      await ecrireContenu(env.DB, CLE_DESIGN_PUBLIE, design);
      await ecrireContenu(env.DB, CLE_DESIGN_BROUILLON, design);
    } else {
      await ecrireContenu(env.DB, CLE_DESIGN_BROUILLON, design);
    }
    return json({ ok: true, etat: b.etat, design });
  }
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
