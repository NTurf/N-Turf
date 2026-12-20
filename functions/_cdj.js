// Turf Manager — les concours de la réunion 1 (20/12/2026, Bruno)
//  ⭐ Le cheval du jour : un seul cheval par jour dans la réunion 1, joué gagnant et placé.
//     Classement du mois : net en points, moins 10 points par jour d'écart en cours (jours d'affilée sans toucher) ;
//     à égalité, le plus petit écart passe devant.
//  🎯 Un cheval par course : un cheval (et un seul) dans chaque course de la réunion 1 qu'on veut jouer.
//     Classement du jour (celui qui a gagné le plus) et cumul du mois.
// Points (jamais d'euros affichés) : rapport PMU × 10 (3,40 € → 34 points), mise 20 points (gagnant + placé).
// Le choix se fait jusqu'à 1 minute avant le départ de la course. Non-partant : choix annulé, rien ne compte.
// Une combinaison gagnante sans rapport n'est jamais comptée perdante : elle reste en attente (règle n° 3).
import { cache, get, BASE, detailReunion } from './_pmu.js';
import { jourParis } from './_acces.js';
import { fil } from './_ecurie.js';

export const MISE = 20, MALUS = 10, FERME_MS = 60000;
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const capN = (s) => String(s || '').toLowerCase().replace(/(^|[\s'-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Du|De|Des|La|Le|Les|D')\b(?=\s|[A-ZÀ-Ý])/g, (m) => m.toLowerCase());

let pret = false;
export async function prepCdj(db) {
  if (pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_cdj (id INTEGER PRIMARY KEY AUTOINCREMENT, cle TEXT UNIQUE NOT NULL, jeu TEXT NOT NULL, jour TEXT NOT NULL,
      uid INTEGER NOT NULL, course INTEGER NOT NULL, cheval INTEGER NOT NULL, nom TEXT, heure INTEGER, statut TEXT NOT NULL DEFAULT 'attente',
      pg INTEGER NOT NULL DEFAULT 0, pp INTEGER NOT NULL DEFAULT 0, place INTEGER, maj TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_cdj_jour ON ec_cdj (jour, jeu)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_cdj_uid ON ec_cdj (uid, jeu, jour)'),
  ]);
  pret = true;
}

// La réunion 1 du jour dans le programme du PMU
export async function reunion1(db, iso) {
  const p = await cache(db, 'prog-' + pmuDate(iso), 120, () => get(`${BASE}/${pmuDate(iso)}`));
  const reu = ((p && p.programme && p.programme.reunions) || []).find((r) => r.numOfficiel === 1);
  return reu || null;
}
const nomHippo = (reu) => capN((reu.hippodrome && (reu.hippodrome.libelleLong || reu.hippodrome.libelleCourt)) || 'Réunion 1').replace(/^Hippodrome (de |d')/i, '');

// Le jour proposé à l'ouverture : aujourd'hui, ou demain quand la réunion 1 du jour est finie (règle n° 1)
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

// Points d'un cheval d'après la course détaillée (detailReunion). null = pas encore réglable (en attente).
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
  // gagnant ou placé sans son rapport : en attente (jamais compté perdant), sauf course d'un jour passé
  if (!passe && ((gagnant && !g.length) || (place && !pl))) return null;
  const pg = g.length ? Math.round(Math.max(...g.map((r) => Number(r.euros) || 0)) * 10) : 0;
  const pp = pl ? Math.round((Number(pl.euros) || 0) * 10) : 0;
  return { pg, pp, place: rang || null };
}

// Règle les choix en attente d'un jour (une lecture de la réunion 1 pour toutes les courses)
export async function reglerJour(db, iso) {
  const now = Date.now(), auj = jourParis(0), passe = iso < auj;
  const L = (await db.prepare("SELECT * FROM ec_cdj WHERE jour = ? AND statut = 'attente' AND (heure IS NULL OR heure < ?)").bind(iso, now).all()).results || [];
  if (!L.length) return;
  const reu = await reunion1(db, iso);
  const courses = reu ? await detailReunion(db, pmuDate(iso), reu) : [];
  const parC = new Map(courses.map((c) => [c.num, c]));
  const hippo = reu ? nomHippo(reu) : 'la réunion 1';
  const ops = [], gagnes = [];
  for (const x of L) {
    const det = parC.get(x.course);
    let r = det ? points(det, x.cheval, passe) : null;
    // course disparue du programme, ou jamais courue la veille : annulée
    if (!r && passe && (!det || !(det.arrivee || []).length)) r = { np: true };
    if (!r) continue;
    if (r.np) { ops.push(db.prepare("UPDATE ec_cdj SET statut = 'annule', maj = datetime('now') WHERE id = ? AND statut = 'attente'").bind(x.id)); continue; }
    ops.push(db.prepare("UPDATE ec_cdj SET statut = 'regle', pg = ?, pp = ?, place = ?, maj = datetime('now') WHERE id = ? AND statut = 'attente'").bind(r.pg, r.pp, r.place, x.id));
    if (x.jeu === 'jour' && r.pg > 0) gagnes.push({ x, r });
  }
  if (ops.length) await db.batch(ops);
  // les beaux coups dans le fil des écuries et le bandeau : le cheval du jour qui gagne
  for (const { x, r } of gagnes) {
    const e = await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(x.uid).first();
    const qui = (e && e.nom) || 'Une écurie';
    await fil(db, 'concours', `⭐ ${qui} : son cheval du jour ${capN(x.nom)} gagne la ${x.course === 1 ? '1re' : x.course + 'e'} course à ${hippo} (+${r.pg + r.pp - MISE} points)`,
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

// Enregistre un choix. jeu : 'jour' (un seul cheval sur la réunion) ou 'course' (un cheval dans cette course)
export async function choisir(db, uid, d, C) {
  const jeu = d.jeu === 'course' ? 'course' : 'jour';
  const iso = String(d.jour || '');
  if (![jourParis(0), jourParis(1)].includes(iso)) return { erreur: 'On ne joue que la réunion 1 d\'aujourd\'hui ou de demain.' };
  const c = (C.courses || []).find((x) => x.c === parseInt(d.course, 10));
  if (!c) return { erreur: 'Course introuvable dans la réunion 1.' };
  if (!c.ouvert) return { erreur: 'Cette course est fermée : les choix se ferment 1 minute avant le départ.' };
  const n = parseInt(d.cheval, 10), p = c.partants.find((x) => x.n === n);
  if (!p || p.np) return { erreur: 'Choisissez un cheval partant (pas un non-partant).' };
  // 20/12/2026 (Bruno) : un choix validé est définitif (en échange, on voit les choix des autres)
  const cle = jeu === 'jour' ? `jour|${iso}|${uid}` : `course|${iso}|${uid}|${c.c}`;
  if (await db.prepare('SELECT 1 FROM ec_cdj WHERE cle = ?').bind(cle).first())
    return { erreur: jeu === 'jour' ? 'Votre cheval du jour est déjà validé : il ne peut plus être changé.' : 'Votre cheval de cette course est déjà validé : il ne peut plus être changé.' };
  try {
    await db.prepare(`INSERT INTO ec_cdj (cle, jeu, jour, uid, course, cheval, nom, heure, maj) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
      .bind(cle, jeu, iso, uid, c.c, n, p.nom, c.heure).run();
  } catch (e) { return { erreur: 'Votre choix est déjà validé : il ne peut plus être changé.' }; }
  return { ok: true };
}
export async function retirer() { return { erreur: 'Un choix validé est définitif : il ne peut plus être retiré.' }; }
async function retirerAncien(db, uid, d) {
  const jeu = d.jeu === 'course' ? 'course' : 'jour', iso = String(d.jour || '');
  const cle = jeu === 'jour' ? `jour|${iso}|${uid}` : `course|${iso}|${uid}|${parseInt(d.course, 10)}`;
  const x = await db.prepare('SELECT heure FROM ec_cdj WHERE cle = ?').bind(cle).first();
  if (!x) return { ok: true };
  if (x.heure && Date.now() > x.heure - FERME_MS) return { erreur: 'La course est partie : le choix ne peut plus être retiré.' };
  await db.prepare("DELETE FROM ec_cdj WHERE cle = ? AND statut = 'attente'").bind(cle).run();
  return { ok: true };
}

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

// ⭐ Classement du mois du cheval du jour
export function calculCdj(rows) {
  const P = new Map();
  for (const x of rows.sort((a, b) => a.jour.localeCompare(b.jour))) {
    let s = P.get(x.uid); if (!s) { s = { uid: x.uid, net: 0, joues: 0, touches: 0, gagnants: 0, ecart: 0, plusLong: 0 }; P.set(x.uid, s); }
    const g = x.pg + x.pp;
    s.joues++; s.net += g - MISE;
    if (g > 0) { s.touches++; s.ecart = 0; if (x.pg > 0) s.gagnants++; }
    else { s.ecart++; s.plusLong = Math.max(s.plusLong, s.ecart); }
  }
  return [...P.values()].map((s) => ({ ...s, malus: s.ecart * MALUS, score: s.net - s.ecart * MALUS }))
    .sort((a, b) => b.score - a.score || a.ecart - b.ecart || b.touches - a.touches);
}
// 🎯 Classement d'un cheval par course (un jour ou un mois)
export function calculCourses(rows) {
  const P = new Map();
  for (const x of rows) {
    let s = P.get(x.uid); if (!s) { s = { uid: x.uid, net: 0, joues: 0, touches: 0, gagnants: 0 }; P.set(x.uid, s); }
    const g = x.pg + x.pp; s.joues++; s.net += g - MISE; if (g > 0) s.touches++; if (x.pg > 0) s.gagnants++;
  }
  return [...P.values()].sort((a, b) => b.net - a.net || b.touches - a.touches || a.joues - b.joues);
}

// Tout ce qu'affiche la page pour un jour
export async function etat(db, uid, iso, C) {
  const mois = iso.slice(0, 7), now = Date.now();
  const tous = (await db.prepare('SELECT uid, jeu, course, cheval, nom, heure, statut, pg, pp, place FROM ec_cdj WHERE jour = ?').bind(iso).all()).results || [];
  const regMois = (await db.prepare("SELECT uid, jeu, jour, pg, pp FROM ec_cdj WHERE statut = 'regle' AND jour >= ? AND jour <= ?").bind(mois + '-01', mois + '-31').all()).results || [];
  const cdj = calculCdj(regMois.filter((x) => x.jeu === 'jour'));
  const crsMois = calculCourses(regMois.filter((x) => x.jeu === 'course'));
  const crsJour = calculCourses(tous.filter((x) => x.jeu === 'course' && x.statut === 'regle'));
  const I = await identites(db, [...cdj, ...crsMois, ...crsJour].map((x) => x.uid).concat(tous.map((x) => x.uid)));
  const habille = (L) => L.slice(0, 100).map((s) => ({ ...s, ...(I.get(s.uid) || { nom: 'Joueur' }), moi: s.uid === uid, uid: undefined }));
  const vue = (x) => ({ course: x.course, cheval: x.cheval, nomCheval: x.nom, statut: x.statut, pg: x.pg, pp: x.pp, place: x.place, parti: !!(x.heure && now > x.heure - FERME_MS) });
  // les choix des autres : cachés tant qu'on n'a pas validé le sien (ou que la course n'est pas partie) — personne ne copie
  const monJour = tous.some((y) => y.jeu === 'jour' && y.uid === uid);
  const mesCourses = new Set(tous.filter((y) => y.jeu === 'course' && y.uid === uid).map((y) => y.course));
  const autresJour = tous.filter((x) => x.jeu === 'jour' && (monJour || (x.heure && now > x.heure - FERME_MS)))
    .map((x) => ({ ...vue(x), ...(I.get(x.uid) || { nom: 'Joueur' }), moi: x.uid === uid }))
    .sort((a, b) => (b.pg + b.pp) - (a.pg + a.pp) || a.course - b.course);
  const autresCourses = tous.filter((x) => x.jeu === 'course' && x.uid !== uid && (mesCourses.has(x.course) || (x.heure && now > x.heure - FERME_MS)))
    .map((x) => ({ course: x.course, cheval: x.cheval, nomCheval: x.nom, statut: x.statut, pg: x.pg, pp: x.pp, nom: (I.get(x.uid) || { nom: 'Joueur' }).nom }));
  const nbJour = tous.filter((x) => x.jeu === 'jour').length;
  const nbCourse = new Set(tous.filter((x) => x.jeu === 'course').map((x) => x.uid)).size;
  return {
    mois, nbJour, nbCourse,
    moi: { jour: (() => { const x = tous.find((y) => y.jeu === 'jour' && y.uid === uid); return x ? vue(x) : null; })(),
      courses: tous.filter((y) => y.jeu === 'course' && y.uid === uid).map(vue) },
    autresJour, autresCourses, monJour,
    classements: { cdj: habille(cdj), coursesJour: habille(crsJour), coursesMois: habille(crsMois) },
  };
}
