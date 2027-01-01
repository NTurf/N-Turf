// Turf Manager — les concours de la réunion 1 (20/12/2026, Bruno ; en fers à cheval depuis le 21/12/2026)
//  ⭐ Le cheval du jour : un seul cheval par jour dans la réunion 1. Mise 30 fers.
//     Gain : 1er = rapport simple gagnant × 30 ; 2e = rapport simple placé × 20 ; 3e = rapport simple placé × 10.
//     Multiplicateur de jour en jour (sans plafond) : chaque victoire +1, chaque 2e ou 3e place +0,5 ;
//     hors des 3 premiers, retour au gain normal (× 1). Un jour non joué ne change rien.
//  🎯 Un cheval par course : un cheval (et un seul) par course jouée, au moins 4 courses le jour où l'on commence.
//     Mise 10 fers par course. Gain : 1er = gagnant × 15 ; 2e = placé × 10 ; 3e = placé × 5.
//     Multiplicateur de course en course dans la journée (même règle), remis à zéro chaque jour.
// Mises prises sur la trésorerie de concours (2 500 fers offerts), puis sur le compte principal quand elle est vide ;
// gains versés dans la trésorerie de concours. Choix jusqu'à 1 heure avant le départ de la course, définitifs.
// Non-partant : choix annulé, mise rendue, le multiplicateur ne bouge pas.
// Une combinaison gagnante sans rapport n'est jamais comptée perdante : elle reste en attente (règle n° 3).
// Les choix d'avant le 21/12/2026 au soir (en points, sans mise) restent affichés tels quels et ne comptent plus aux classements.
import { cache, get, BASE, detailReunion } from './_pmu.js';
import { jourParis } from './_acces.js';
import { fil, opsMise, opsRembourse, cmouv, prepEcurie } from './_ecurie.js';
import { classement as classementQuinte, bornesMois } from './_concours.js';

export const MISE = 20, MALUS = 10;                       // ancien système (points), gardé pour l'historique
export const MISE_JOUR = 30, MISE_COURSE = 10, MIN_COURSES = 4;
export const COEF = { jour: [30, 20, 10], course: [15, 10, 5] };
export const FERME_MS = 60 * 60000;                       // 21/12/2026 (Bruno) : 1 heure avant le départ
export const PODIUM = [5000, 3000, 1500];                 // primes du podium du mois, par concours
export const TITRES = ['Directeur de courses', 'Palefrenier', 'Lad'];
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const capN = (s) => String(s || '').toLowerCase().replace(/(^|[\s'-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Du|De|Des|La|Le|Les|D')\b(?=\s|[A-ZÀ-Ý])/g, (m) => m.toLowerCase());
const fmt = (n) => Math.round(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');

let pret = false;
export async function prepCdj(db) {
  if (pret) return;
  await prepEcurie(db);
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_cdj (id INTEGER PRIMARY KEY AUTOINCREMENT, cle TEXT UNIQUE NOT NULL, jeu TEXT NOT NULL, jour TEXT NOT NULL,
      uid INTEGER NOT NULL, course INTEGER NOT NULL, cheval INTEGER NOT NULL, nom TEXT, heure INTEGER, statut TEXT NOT NULL DEFAULT 'attente',
      pg INTEGER NOT NULL DEFAULT 0, pp INTEGER NOT NULL DEFAULT 0, place INTEGER, maj TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_cdj_jour ON ec_cdj (jour, jeu)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_cdj_uid ON ec_cdj (uid, jeu, jour)'),
  ]);
  // 21/12/2026 : en fers — mise (c = trésorerie de concours, t = compte principal), multiplicateur, gain, résultat (g, p, x)
  for (const col of ['mise INTEGER', 'mise_c INTEGER', 'mise_t INTEGER', 'mult REAL', 'gain INTEGER', 'res TEXT']) {
    try { await db.prepare('ALTER TABLE ec_cdj ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ }
  }
  pret = true;
}

// La réunion 1 du jour dans le programme du PMU
export async function reunion1(db, iso) {
  const p = await cache(db, 'prog-' + pmuDate(iso), 120, () => get(`${BASE}/${pmuDate(iso)}`));
  const reu = ((p && p.programme && p.programme.reunions) || []).find((r) => r.numOfficiel === 1);
  return reu || null;
}
const nomHippo = (reu) => capN((reu.hippodrome && (reu.hippodrome.libelleLong || reu.hippodrome.libelleCourt)) || 'Réunion 1').replace(/^Hippodrome (de |d')/i, '');

// Le jour proposé à l'ouverture : aujourd'hui, ou demain quand la réunion 1 du jour est fermée (règle n° 1)
export async function jourParDefaut(db) {
  const auj = jourParis(0), dem = jourParis(1);
  try {
    const r = await reunion1(db, auj);
    const fin = r ? Math.max(...(r.courses || []).map((c) => c.heureDepart || 0)) : 0;
    if (r && Date.now() < fin - FERME_MS) return auj;
    if (await reunion1(db, dem)) return dem;
  } catch (e) { /* */ }
  return auj;
}

// Résultat d'un cheval d'après la course détaillée (detailReunion). null = pas encore réglable (en attente).
// pg / pp : rapports simple gagnant / simple placé × 10 (en dixièmes d'euro, comme avant)
export function points(det, n, passe) {
  const p = (det.partants || []).find((x) => x.n === n);
  if (!p) return null;
  if (p.np) return { np: true };
  const arr = (det.arrivee || []).map(Number);
  if (!arr.length) return null;
  const raps = det.rapports || [];
  if (!raps.length && !passe) return null;
  const nb = (det.partants || []).filter((x) => !x.np).length, nbPlaces = nb >= 8 ? 3 : nb >= 4 ? 2 : 0;
  const rang = arr.indexOf(n) + 1;
  const g = raps.filter((r) => /^gagnant$/i.test(String(r.nom || '').trim()) && (r.comb || []).map(Number).includes(n));
  const pl = raps.find((r) => new RegExp('^plac[ée]\\s+0*' + n + '$', 'i').test(String(r.nom || '').trim()));
  const gagnant = rang === 1 || g.length > 0, place = (rang >= 1 && rang <= nbPlaces) || !!pl;
  if (!passe && ((gagnant && !g.length) || (place && !pl))) return null;
  const pg = g.length ? Math.round(Math.max(...g.map((r) => Number(r.euros) || 0)) * 10) : 0;
  const pp = pl ? Math.round((Number(pl.euros) || 0) * 10) : 0;
  return { pg, pp, place: rang || null };
}
// Type de résultat déjà connu d'après la seule arrivée (g, p, x), même si le rapport simple
// n'est pas encore publié : le multiplicateur de course en course ne dépend que de ce type.
// Sans cela, une course en attente de rapport bloquait toutes les suivantes de la journée.
export function resConnu(det, n) {
  if (!det) return null;
  const p = (det.partants || []).find((x) => x.n === n);
  if (!p) return null;
  if (p.np) return 'np';
  const arr = (det.arrivee || []).map(Number);
  if (!arr.length) return null;
  const nb = (det.partants || []).filter((x) => !x.np).length, nbPlaces = nb >= 8 ? 3 : nb >= 4 ? 2 : 0;
  const rang = arr.indexOf(n) + 1;
  if (rang === 1) return 'g';
  if (rang >= 2 && rang <= nbPlaces) return 'p';
  return 'x';
}
// Gain de base (sans multiplicateur) et type de résultat : g = gagnant, p = 2e ou 3e payé, x = hors des 3 premiers
export function gainBase(jeu, r) {
  const k = COEF[jeu === 'course' ? 'course' : 'jour'];
  if (r.place === 1 && r.pg > 0) return { base: r.pg / 10 * k[0], res: 'g' };
  if (r.place === 2 && r.pp > 0) return { base: r.pp / 10 * k[1], res: 'p' };
  if (r.place === 3 && r.pp > 0) return { base: r.pp / 10 * k[2], res: 'p' };
  return { base: 0, res: 'x' };
}
// Multiplicateur après une suite de résultats (g, p, x) : départ × 1, victoire +1, place +0,5, sinon retour à × 1
export function multApres(suite) {
  let m = 1;
  for (const r of suite) { if (r === 'g') m += 1; else if (r === 'p') m += 0.5; else if (r === 'x') m = 1; }
  return m;
}
async function multJour(db, uid, avant) {
  const L = (await db.prepare("SELECT res FROM ec_cdj WHERE uid = ? AND jeu = 'jour' AND mise IS NOT NULL AND statut = 'regle' AND jour >= ? AND jour < ? ORDER BY jour").bind(uid, avant.slice(0, 4) + '-01-01', avant).all()).results || []; // multiplicateur reparti à zéro chaque année (31/12/2026, Bruno)
  return multApres(L.map((x) => x.res));
}

// Règle les choix en attente d'un jour (une lecture de la réunion 1 pour toutes les courses)
export async function reglerJour(db, iso) {
  const now = Date.now(), auj = jourParis(0), passe = iso < auj;
  const L = (await db.prepare("SELECT * FROM ec_cdj WHERE jour = ? AND statut = 'attente' AND (heure IS NULL OR heure < ?) ORDER BY uid, course").bind(iso, now).all()).results || [];
  if (!L.length) return;
  const reu = await reunion1(db, iso);
  const courses = reu ? await detailReunion(db, pmuDate(iso), reu) : [];
  const parC = new Map(courses.map((c) => [c.num, c]));
  const hippo = reu ? nomHippo(reu) : 'la réunion 1';
  const ops = [], beaux = [];
  // un cheval par course : les résultats déjà connus de la journée, par joueur (pour le multiplicateur de course en course)
  const journeeDe = new Map();
  const journee = async (uid) => {
    if (!journeeDe.has(uid)) journeeDe.set(uid, (await db.prepare("SELECT id, course, cheval, statut, res FROM ec_cdj WHERE uid = ? AND jeu = 'course' AND jour = ? AND mise IS NOT NULL ORDER BY course").bind(uid, iso).all()).results || []);
    return journeeDe.get(uid);
  };
  for (const x of L) {
    const det = parC.get(x.course);
    let r = det ? points(det, x.cheval, passe) : null;
    if (!r && passe && (!det || !(det.arrivee || []).length)) r = { np: true };
    if (!r) continue;
    const fers = x.mise != null;
    if (r.np) {
      ops.push(db.prepare("UPDATE ec_cdj SET statut = 'annule', maj = datetime('now') WHERE id = ? AND statut = 'attente'").bind(x.id));
      if (fers) ops.push(...opsRembourse(db, x.uid, auj, x.mise_c || 0, x.mise_t || 0, `Mise rendue (non-partant) · ${x.jeu === 'jour' ? 'cheval du jour' : 'C' + x.course}`, 'cdjr-' + x.id));
      if (fers && x.jeu === 'course') { const J = await journee(x.uid); const y = J.find((z) => z.id === x.id); if (y) y.statut = 'annule'; }
      continue;
    }
    if (!fers) { // ancien système en points
      ops.push(db.prepare("UPDATE ec_cdj SET statut = 'regle', pg = ?, pp = ?, place = ?, maj = datetime('now') WHERE id = ? AND statut = 'attente'").bind(r.pg, r.pp, r.place, x.id));
      continue;
    }
    const b = gainBase(x.jeu, r);
    let mult = 1;
    if (x.jeu === 'jour') mult = await multJour(db, x.uid, iso);
    else {
      const J = await journee(x.uid);
      const avant = J.filter((z) => z.course < x.course && z.statut !== 'annule');
      // Une course d'avant encore en attente de rapport ne bloque plus la journée :
      // son type de résultat se lit dans l'arrivée. On n'attend que si l'arrivée elle-même manque.
      const suite = [];
      let inconnu = false;
      for (const z of avant) {
        if (z.statut === 'regle') { suite.push(z.res); continue; }
        const rz = resConnu(parC.get(z.course), z.cheval);
        if (!rz) { inconnu = true; break; }
        if (rz !== 'np') suite.push(rz);
      }
      if (inconnu) continue;
      mult = multApres(suite);
      const y = J.find((z) => z.id === x.id); if (y) { y.statut = 'regle'; y.res = b.res; }
    }
    const gain = Math.round(b.base * mult);
    ops.push(db.prepare("UPDATE ec_cdj SET statut = 'regle', pg = ?, pp = ?, place = ?, res = ?, mult = ?, gain = ?, maj = datetime('now') WHERE id = ? AND statut = 'attente'")
      .bind(r.pg, r.pp, r.place, b.res, mult, gain, x.id));
    if (gain > 0) ops.push(...cmouv(db, x.uid, auj, 'gain', gain, `${x.jeu === 'jour' ? '⭐ Cheval du jour' : '🎯 C' + x.course} · ${capN(x.nom)} ${r.place === 1 ? '1er' : r.place + 'e'}${mult > 1 ? ' (× ' + String(mult).replace('.', ',') + ')' : ''}`, 'cdjg-' + x.id));
    if (x.jeu === 'jour' && b.res === 'g') beaux.push({ x, gain, mult });
  }
  // par petits lots : un gros volume de règlements ne doit pas tout faire échouer d'un coup
  for (let i = 0; i < ops.length; i += 60) await db.batch(ops.slice(i, i + 60));
  for (const { x, gain, mult } of beaux) {
    const e = await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(x.uid).first();
    const qui = (e && e.nom) || 'Une écurie';
    await fil(db, 'concours', `⭐ ${qui} : son cheval du jour ${capN(x.nom)} gagne la ${x.course === 1 ? '1re' : x.course + 'e'} course à ${hippo} (+${fmt(gain)} fers${mult > 1 ? ', × ' + String(mult).replace('.', ',') : ''})`,
      { cheval: x.nom, cle: 'cdj-' + x.id });
  }
}
// Les jours passés restés en attente (au plus 2 par appel)
export async function reglerRetard(db) {
  const J = ((await db.prepare("SELECT DISTINCT jour FROM ec_cdj WHERE statut = 'attente' AND jour < ? ORDER BY jour LIMIT 2").bind(jourParis(0)).all()).results || []).map((x) => x.jour);
  for (const j of J) { try { await reglerJour(db, j); } catch (e) { /* on réessaiera */ } }
}

// Les courses de la réunion 1 (pour la page) : partants, état, arrivée
export async function courses(db, iso) {
  const reu = await reunion1(db, iso);
  if (!reu) return { hippo: null, courses: [] };
  const D = await detailReunion(db, pmuDate(iso), reu), now = Date.now();
  return { hippo: nomHippo(reu), courses: D.map((c) => ({
    c: c.num, heure: c.heure, libelle: c.libelle, discipline: c.discipline, distance: c.distance,
    ouvert: !!(c.heure && now < c.heure - FERME_MS) && !(c.arrivee || []).length,
    arrivee: (c.arrivee || []).slice(0, 4),
    partants: (c.partants || []).map((p) => ({ n: p.n, nom: p.nom, np: p.np, monte: p.monte })),
  })) };
}

// Enregistre un ou plusieurs choix (d.choix = [{ course, cheval }]) — jeu 'jour' : un seul cheval ; 'course' : un par course
export async function choisir(db, uid, d, C) {
  const jeu = d.jeu === 'course' ? 'course' : 'jour';
  const iso = String(d.jour || '');
  if (![jourParis(0), jourParis(1)].includes(iso)) return { erreur: 'On ne joue que la réunion 1 d\'aujourd\'hui ou de demain.' };
  const liste = Array.isArray(d.choix) ? d.choix : [{ course: d.course, cheval: d.cheval }];
  const vus = new Set(), L = [];
  for (const ch of liste) {
    const c = (C.courses || []).find((x) => x.c === parseInt(ch.course, 10));
    if (!c) return { erreur: 'Course introuvable dans la réunion 1.' };
    if (vus.has(c.c)) return { erreur: 'Un seul cheval par course.' };
    vus.add(c.c);
    if (!c.ouvert) return { erreur: `La ${c.c === 1 ? '1re' : c.c + 'e'} course est fermée : les choix se ferment 1 heure avant le départ.` };
    const n = parseInt(ch.cheval, 10), p = c.partants.find((x) => x.n === n);
    if (!p || p.np) return { erreur: 'Choisissez un cheval partant (pas un non-partant).' };
    L.push({ c, n, p });
  }
  if (!L.length) return { erreur: 'Choisissez un cheval.' };
  if (jeu === 'jour' && L.length > 1) return { erreur: 'Un seul cheval du jour.' };
  if (jeu === 'course') {
    const deja = ((await db.prepare("SELECT COUNT(*) n FROM ec_cdj WHERE uid = ? AND jeu = 'course' AND jour = ? AND mise IS NOT NULL AND statut <> 'annule'").bind(uid, iso).first()) || {}).n || 0;
    if (deja + L.length < MIN_COURSES) return { erreur: `Pour commencer la journée, choisissez au moins ${MIN_COURSES} chevaux (un dans ${MIN_COURSES} courses différentes), puis validez-les ensemble.` };
  }
  const mise = (jeu === 'jour' ? MISE_JOUR : MISE_COURSE) * L.length;
  const pay = await opsMise(db, uid, mise, jourParis(0), jeu === 'jour' ? `⭐ Mise du cheval du jour (${iso.split('-').reverse().join('/')})` : `🎯 Mise d'un cheval par course · ${L.length} course${L.length > 1 ? 's' : ''} (${iso.split('-').reverse().join('/')})`, `cdjm-${jeu}-${iso}-${uid}-${L.map((x) => x.c.c).join('.')}`);
  if (pay.erreur) return pay;
  // répartition de la mise entre trésorerie de concours et compte principal, choix par choix
  let resteC = pay.c;
  const ins = L.map(({ c, n, p }) => {
    const m = jeu === 'jour' ? MISE_JOUR : MISE_COURSE, mc = Math.min(m, resteC); resteC -= mc;
    const cle = jeu === 'jour' ? `jour|${iso}|${uid}` : `course|${iso}|${uid}|${c.c}`;
    return db.prepare(`INSERT INTO ec_cdj (cle, jeu, jour, uid, course, cheval, nom, heure, mise, mise_c, mise_t, maj) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
      .bind(cle, jeu, iso, uid, c.c, n, p.nom, c.heure, m, mc, m - mc);
  });
  // tout ou rien : si un choix existe déjà, rien n'est enregistré ni payé
  try { await db.batch([...ins, ...pay.ops]); }
  catch (e) { return { erreur: jeu === 'jour' ? 'Votre cheval du jour est déjà validé : il ne peut plus être changé.' : 'Un de ces chevaux est déjà validé dans sa course : il ne peut plus être changé.' }; }
  return { ok: true, mise };
}
export async function retirer() { return { erreur: 'Un choix validé est définitif : il ne peut plus être retiré.' }; }

// Noms d'écurie et casaques des joueurs
async function identites(db, uids) {
  const M = new Map(); const L = [...new Set(uids)];
  for (let i = 0; i < L.length; i += 80) {
    const lot = L.slice(i, i + 80); if (!lot.length) continue;
    const r = (await db.prepare(`SELECT u.id, u.pseudo, e.nom, e.casaque FROM users u LEFT JOIN ec_joueurs e ON e.uid = u.id WHERE u.id IN (${lot.map(() => '?').join(',')})`).bind(...lot).all()).results || [];
    for (const x of r) { let c = null; try { c = x.casaque ? JSON.parse(x.casaque) : null; } catch (e) {} M.set(x.id, { nom: x.nom || x.pseudo || 'Joueur', casaque: c }); }
  }
  return M;
}

// ⭐ / 🎯 Classements en fers : net = gains − mises (choix en fers seulement)
export function calculFers(rows) {
  const P = new Map();
  for (const x of rows.slice().sort((a, b) => a.jour.localeCompare(b.jour) || a.course - b.course)) {
    let s = P.get(x.uid); if (!s) { s = { uid: x.uid, net: 0, mises: 0, gains: 0, joues: 0, touches: 0, gagnants: 0, suite: [] }; P.set(x.uid, s); }
    s.joues++; s.mises += x.mise || 0; s.gains += x.gain || 0; s.net += (x.gain || 0) - (x.mise || 0);
    if (x.res === 'g' || x.res === 'p') s.touches++; if (x.res === 'g') s.gagnants++;
    s.suite.push(x.res);
  }
  return [...P.values()].map((s) => { const m = multApres(s.suite); delete s.suite; return { ...s, mult: m }; })
    .sort((a, b) => b.net - a.net || b.touches - a.touches || a.joues - b.joues);
}

// Tout ce qu'affiche la page pour un jour
export async function etat(db, uid, iso, C) {
  const mois = iso.slice(0, 7), now = Date.now();
  const tous = (await db.prepare('SELECT uid, jeu, course, cheval, nom, heure, statut, pg, pp, place, mise, mult, gain, res FROM ec_cdj WHERE jour = ?').bind(iso).all()).results || [];
  const regMois = (await db.prepare("SELECT uid, jeu, jour, course, mise, gain, res FROM ec_cdj WHERE statut = 'regle' AND mise IS NOT NULL AND jour >= ? AND jour <= ?").bind(mois + '-01', mois + '-31').all()).results || [];
  const cdj = calculFers(regMois.filter((x) => x.jeu === 'jour'));
  const crsMois = calculFers(regMois.filter((x) => x.jeu === 'course'));
  const crsJour = calculFers(tous.filter((x) => x.jeu === 'course' && x.statut === 'regle' && x.mise != null).map((x) => ({ ...x, jour: iso })));
  const I = await identites(db, [...cdj, ...crsMois, ...crsJour].map((x) => x.uid).concat(tous.map((x) => x.uid)));
  const habille = (L) => L.slice(0, 100).map((s) => ({ ...s, ...(I.get(s.uid) || { nom: 'Joueur' }), moi: s.uid === uid, uid: undefined }));
  // « parti » = le départ est passé (avant, les choix sont fermés depuis 1 heure mais la course n'est pas partie)
  const vue = (x) => ({ course: x.course, cheval: x.cheval, nomCheval: x.nom, statut: x.statut, pg: x.pg, pp: x.pp, place: x.place, mise: x.mise, mult: x.mult, gain: x.gain, res: x.res, parti: !!(x.heure && now >= x.heure) });
  const monJour = tous.some((y) => y.jeu === 'jour' && y.uid === uid);
  const mesCourses = new Set(tous.filter((y) => y.jeu === 'course' && y.uid === uid).map((y) => y.course));
  const autresJour = tous.filter((x) => x.jeu === 'jour' && (monJour || (x.heure && now >= x.heure)))
    .map((x) => ({ ...vue(x), ...(I.get(x.uid) || { nom: 'Joueur' }), moi: x.uid === uid }))
    .sort((a, b) => ((b.gain || 0) - (a.gain || 0)) || a.course - b.course);
  const autresCourses = tous.filter((x) => x.jeu === 'course' && x.uid !== uid && (mesCourses.has(x.course) || (x.heure && now >= x.heure)))
    .map((x) => ({ ...vue(x), nom: (I.get(x.uid) || { nom: 'Joueur' }).nom }));
  const nbJour = tous.filter((x) => x.jeu === 'jour').length;
  const nbCourse = new Set(tous.filter((x) => x.jeu === 'course').map((x) => x.uid)).size;
  // le multiplicateur en cours du joueur (cheval du jour) et sa trésorerie de concours
  let multMoi = 1, tresorC = null, tresor = null;
  try { multMoi = await multJour(db, uid, monJour ? iso : '9999-99-99'); } catch (e) {}
  try { const j = await db.prepare('SELECT tresor, tresor_c FROM ec_joueurs WHERE uid = ?').bind(uid).first(); if (j) { tresorC = j.tresor_c; tresor = j.tresor; } } catch (e) {}
  return {
    mois, nbJour, nbCourse, multMoi, tresorC, tresor,
    moi: { jour: (() => { const x = tous.find((y) => y.jeu === 'jour' && y.uid === uid); return x ? vue(x) : null; })(),
      courses: tous.filter((y) => y.jeu === 'course' && y.uid === uid).map(vue) },
    autresJour, autresCourses, monJour,
    classements: { cdj: habille(cdj), coursesJour: habille(crsJour), coursesMois: habille(crsMois) },
  };
}

// ===== Podiums du mois (21/12/2026, Bruno) : un par concours ; 1er Directeur de courses 5 000 fers, 2e Palefrenier 3 000, 3e Lad 1 500 =====
export async function podiums(db, mois) {
  const regMois = (await db.prepare("SELECT uid, jeu, jour, course, mise, gain, res FROM ec_cdj WHERE statut = 'regle' AND mise IS NOT NULL AND jour >= ? AND jour <= ?").bind(mois + '-01', mois + '-31').all()).results || [];
  const cdj = calculFers(regMois.filter((x) => x.jeu === 'jour')).slice(0, 3);
  const crs = calculFers(regMois.filter((x) => x.jeu === 'course')).slice(0, 3);
  let qui = [];
  try {
    const [m1, m2] = bornesMois(mois + '-15');
    const Q = await classementQuinte(db, m1, m2, true, 'tm');
    qui = (Q.liste || []).filter((x) => !x.robot && x.jouesFers).slice(0, 3).map((x) => ({ uid: x.id, net: x.net, joues: x.joues }));
  } catch (e) {}
  const I = await identites(db, [...cdj, ...crs, ...qui].map((x) => x.uid));
  const hab = (L) => L.map((s, i) => ({ rang: i + 1, titre: TITRES[i], prime: PODIUM[i], net: Math.round(s.net), joues: s.joues, uid: s.uid, ...(I.get(s.uid) || { nom: 'Joueur' }) }));
  return { mois, quinte: hab(qui), jour: hab(cdj), course: hab(crs) };
}
// Versement des podiums du mois écoulé (une seule fois, au premier passage du mois suivant)
export async function payerPodiums(db) {
  const auj = jourParis(0), t = new Date(auj.slice(0, 7) + '-01T12:00:00Z'); t.setUTCDate(0);
  const dernier = t.toISOString().slice(0, 7);
  if (dernier < '2026-12') return;
  // Rattrapage de tous les mois écoulés, pour ne jamais perdre la clôture de décembre.
  for (let mois = '2026-12'; mois <= dernier;) {
    await payerPodiumsMois(db, auj, mois);
    const d = new Date(mois + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); mois = d.toISOString().slice(0, 7);
  }
}
async function payerPodiumsMois(db, auj, mois) {
  const fait = await db.prepare("SELECT valeur FROM ec_meta WHERE cle = ?").bind('podium-' + mois).first();
  if (fait) return;
  const lock = await db.prepare("INSERT OR IGNORE INTO ec_meta (cle, valeur) VALUES (?, ?)").bind('podium-' + mois, 'en-cours').run();
  if (!lock.meta || !lock.meta.changes) return;
  try {
  const P = await podiums(db, mois), ops = [];
  const NOMS = { quinte: 'Concours Quinté+', jour: 'Le cheval du jour', course: 'Un cheval par course' };
  for (const k of ['quinte', 'jour', 'course']) for (const x of P[k]) {
    if (!(await db.prepare('SELECT 1 FROM ec_joueurs WHERE uid = ?').bind(x.uid).first())) continue;
    ops.push(...cmouv(db, x.uid, auj, 'podium', x.prime, `🏆 Podium ${mois.split('-').reverse().join('/')} · ${NOMS[k]} : ${x.titre}`, `pod-${mois}-${k}-${x.rang}`));
  }
  if (ops.length) await db.batch(ops);
  await db.prepare("UPDATE ec_meta SET valeur = ? WHERE cle = ?").bind(auj, 'podium-' + mois).run();
  for (const k of ['quinte', 'jour', 'course']) if (P[k][0]) await fil(db, 'concours', `🏆 ${P[k][0].nom} est Directeur de courses du mois (${NOMS[k]}) : +${fmt(P[k][0].prime)} fers`, { cle: `podf-${mois}-${k}` });
  } catch (e) { await db.prepare("DELETE FROM ec_meta WHERE cle = ? AND valeur = 'en-cours'").bind('podium-' + mois).run(); throw e; }
}
