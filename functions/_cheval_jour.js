// DEUX CHEVAUX N-TURF, BIEN SÉPARÉS (27/12/2026, Bruno) :
// 1) Le CHEVAL DU QUINTÉ : dans la course du Quinté+ seulement, en plus des trois
//    approches du ticket test. Depuis le 01/01/2027 (Bruno) : la base du jour
//    issue des données Quinté du jour passe en premier, repli sur le critère
//    historique si elle est absente. Figé avant le départ, jamais modifié ensuite, bilan
//    séparé (1 € gagnant + 1 € placé). Candidat interne le plus solide mesuré
//    dans les 3 (archive 264 courses, jamais affiché publiquement, aucune promesse).
//    Table historique td_cheval_jour conservée : le bilan commencé le 26/12 continue.
// 2) Le VRAI CHEVAL DU JOUR : un seul cheval par jour, dans n'importe quelle
//    réunion et n'importe quelle course (hors course du Quinté+, pour ne pas le
//    confondre avec le cheval du Quinté), susceptible de faire l'arrivée, avec
//    une cote d'au moins 5 contre 1 relevée au moment où il est figé. Choisi
//    parmi les 3 premiers de la synthèse N-TURF publiée de chaque course :
//    rang dans la synthèse, accord des classements et discipline départagent,
//    une cote entre 5 et 12 est préférée à un très gros outsider. Figé avant
//    le départ, jamais modifié ensuite, bilan séparé, aucune promesse.
// Le choix personnel de Bruno (extras.cheval) reste le sien, à part : il ne
// remplace ni l'un ni l'autre.
import { lireContenu } from './_auth.js';
import { detailCourse } from './_pmu.js';
import { prog, courseBrute, jourParis } from './_jeu.js';
import { recalculerQuinte } from './_quinte.js';
import { classementCommun, quinteCoherent, quintePourJour } from './_ticket_test.js';
import { cpcDuJour, coursesDe } from './_banc_marqueurs.js';

export const CDJ_DEBUT = '2026-12-26'; // cheval du Quinté : rien de rétroactif
export const VCDJ_DEBUT = '2026-12-28'; // vrai cheval du jour : premier jour plein, rien de rétroactif
export const CDJ_COUT = 2; // 1 € gagnant + 1 € placé, pour chacun des deux chevaux
export const VCDJ_COTE_MIN = 5; // cote minimum du vrai cheval du jour : 5 contre 1
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

let pret = false;
export async function initChevalJour(db) {
  if (pret) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS td_cheval_jour (date TEXT PRIMARY KEY, r INTEGER, c INTEGER,
    hippodrome TEXT, course TEXT, heure INTEGER, n INTEGER, nom TEXT,
    statut TEXT NOT NULL DEFAULT 'attente', rang INTEGER, arrivee TEXT, gain REAL, detail TEXT,
    cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT)`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS td_vrai_cheval_jour (date TEXT PRIMARY KEY, r INTEGER, c INTEGER,
    hippodrome TEXT, course TEXT, heure INTEGER, n INTEGER, nom TEXT, cote REAL,
    statut TEXT NOT NULL DEFAULT 'attente', rang INTEGER, arrivee TEXT, gain REAL, detail TEXT,
    cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT)`).run();
  pret = true;
}

// Candidat depuis le Quinté publié par Bruno : le plus solide mesuré dans les 3 d'abord.
async function candidatQuinte(db, iso) {
  const q = await quintePourJour(db, iso);
  if (!q || !q.lignes) return null;
  const m = recalculerQuinte(JSON.parse(JSON.stringify(q)));
  const ordre = [];
  if (q.perso && q.perso.length) ordre.push(q.perso[0]);
  if (m.signal && m.signal.length === 1) ordre.push(m.signal[0]);
  if (m.plusCiteUnique) ordre.push(m.plusCiteUnique);
  ordre.push(...classementCommun(q));
  const p = await prog(db, iso);
  let cible = null;
  for (const re of (p && p.programme && p.programme.reunions) || []) for (const c of re.courses || [])
    if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) cible = { re, c };
  if (!cible) return null;
  const { re, c } = cible;
  if (!c.heureDepart || Date.now() > c.heureDepart - 5 * 60000) return null; // jamais après le départ
  const det = await detailCourse(db, pmuDate(iso), re.numOfficiel, c);
  const partants = (det.partants || []).filter((x) => !x.np);
  if (!quinteCoherent(q, new Set(partants.map((x) => x.n)), partants.length)) return null; // données d'un autre jour : rien n'est figé
  const parNum = new Map(partants.map((x) => [x.n, x]));
  const n = [...new Set(ordre.map(Number))].find((x) => parNum.has(x));
  if (!n) return null;
  return { r: re.numOfficiel, c: c.numOrdre, hippodrome: (re.hippodrome && (re.hippodrome.libelleCourt || re.hippodrome.libelleLong)) || '',
    course: c.libelle || '', heure: c.heureDepart, n, nom: parNum.get(n).nom || '' };
}

// Vrai cheval du jour : parmi les 3 premiers de la synthèse N-TURF publiée de
// chaque course du jour, toutes réunions, hors course du Quinté+, course pas
// encore partie, cote d'au moins 5 contre 1 relevée au moment du choix.
// Le rang dans la synthèse commande d'abord (susceptible de faire l'arrivée),
// l'accord fort et le trot départagent, une cote de 5 à 12 est préférée.
async function candidatVraiJour(db, iso) {
  const d = await cpcDuJour(db, iso);
  if (!d) return null;
  const p = await prog(db, iso).catch(() => null);
  if (!p) return null; // sans programme, on ne risque pas de retomber sur le Quinté : on réessaiera
  let quinte = null;
  for (const re of (p.programme && p.programme.reunions) || []) for (const c of re.courses || [])
    if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) quinte = { r: re.numOfficiel, c: c.numOrdre };
  const maintenant = Date.now();
  const candidats = [];
  for (const v of coursesDe(d)) {
    if (!v.reunion || !v.heure || maintenant > v.heure - 5 * 60000) continue; // jamais après le départ
    if (quinte && v.reunion === quinte.r && v.course === quinte.c) continue; // pas la course du Quinté
    v.top3.forEach((x, rang) => {
      if (!x.n) return;
      const cote = Number(x.cote) || 0;
      if (cote > 0 && cote < VCDJ_COTE_MIN) return; // cote connue sous 5 : écarté tout de suite
      let score = [30, 24, 18][rang] || 0;
      if (v.accord === 'fort') score += 12;
      if (v.trot) score += 8;
      if (cote >= 5 && cote <= 8) score += 10;
      else if (cote > 8 && cote <= 12) score += 6;
      else if (cote > 12 && cote <= 20) score += 2;
      else if (cote > 20) score -= 6;
      candidats.push({ v, x, rang, cote: cote || null, score });
    });
  }
  candidats.sort((a, b) => b.score - a.score || (a.cote || 99) - (b.cote || 99) || a.v.heure - b.v.heure);
  // Vérification sur les partants officiels, dans l'ordre du classement :
  // pas non-partant, et cote relevée au moins 5 contre 1.
  for (const cand of candidats.slice(0, 12)) {
    const { v, x } = cand;
    let cote = cand.cote, nom = x.nom || '';
    try {
      const brut = courseBrute(p, v.reunion, v.course);
      if (!brut) continue;
      const det = await detailCourse(db, pmuDate(iso), v.reunion, brut.c);
      const partant = (det.partants || []).find((y) => y.n === x.n);
      if (!partant || partant.np) continue;
      nom = partant.nom || nom;
      const coteOfficielle = Number(partant.cote) || Number(partant.coteRef) || 0;
      if (coteOfficielle > 0) cote = coteOfficielle;
    } catch (e) { /* partants officiels indisponibles : on garde la cote de la synthèse publiée */ }
    if (!(cote >= VCDJ_COTE_MIN)) continue;
    return { r: v.reunion, c: v.course, hippodrome: v.hippo, course: v.libelle, heure: v.heure, n: x.n, nom, cote: Math.round(cote * 10) / 10 };
  }
  return null; // aucun cheval à 5 contre 1 susceptible de faire l'arrivée ce jour-là : pas de cheval du jour, sans rattrapage
}

// Fige le cheval du Quinté d'un jour (aujourd'hui ou demain), avant le départ.
async function figerQuinte(db, iso) {
  if (iso < CDJ_DEBUT) return;
  const deja = await db.prepare('SELECT * FROM td_cheval_jour WHERE date = ?').bind(iso).first();
  // Correction tracée du 01/01/2027 seulement : cheval figé le 31/12 depuis
  // les données du Quinté du 02/01 (n°15). Avant le départ, régénéré depuis
  // les données du jour, règle inchangée.
  const aCorriger = deja && iso === '2027-01-01' && deja.statut === 'attente' && deja.n === 15
    && !(deja.detail || '').includes('régénéré');
  if (deja && !aCorriger) return;
  const cand = await candidatQuinte(db, iso).catch(() => null);
  if (!cand) return; // Quinté pas encore publié avant le départ : pas de cheval du Quinté ce jour-là, sans rattrapage
  if (aCorriger) {
    if (cand.n === deja.n) return;
    await db.prepare(`UPDATE td_cheval_jour SET r = ?, c = ?, hippodrome = ?, course = ?, heure = ?, n = ?, nom = ?, detail = ?
      WHERE date = ? AND statut = 'attente' AND n = 15`)
      .bind(cand.r, cand.c, cand.hippodrome, cand.course, cand.heure, cand.n, cand.nom,
        JSON.stringify(['Cheval régénéré avant le départ le 01/01/2027 : figé le 31/12 depuis les données du Quinté du 02/01 (18 partants), règle inchangée.']),
        iso).run();
    return;
  }
  await db.prepare(`INSERT OR IGNORE INTO td_cheval_jour (date, r, c, hippodrome, course, heure, n, nom, statut)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'attente')`)
    .bind(iso, cand.r, cand.c, cand.hippodrome, cand.course, cand.heure, cand.n, cand.nom).run();
}

// Fige le vrai cheval du jour d'un jour (aujourd'hui ou demain), avant le départ.
async function figerVraiJour(db, iso) {
  if (iso < VCDJ_DEBUT) return;
  const deja = await db.prepare('SELECT date FROM td_vrai_cheval_jour WHERE date = ?').bind(iso).first();
  if (deja) return;
  const cand = await candidatVraiJour(db, iso).catch(() => null);
  if (!cand) return;
  await db.prepare(`INSERT OR IGNORE INTO td_vrai_cheval_jour (date, r, c, hippodrome, course, heure, n, nom, cote, statut)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'attente')`)
    .bind(iso, cand.r, cand.c, cand.hippodrome, cand.course, cand.heure, cand.n, cand.nom, cand.cote).run();
}

// Figement à la publication habituelle de Bruno (Quinté, course par course, bascule) :
// les deux chevaux sont figés, chacun de son côté.
export async function figerChevalJour(db, iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return;
  await initChevalJour(db);
  await figerQuinte(db, iso).catch(() => {});
  await figerVraiJour(db, iso).catch(() => {});
}

// Règle les chevaux du jour en attente, aux rapports officiels. Anti-double sur le statut.
// Une combinaison gagnante sans rapport n'est jamais comptée perdante (règle n° 3).
async function regler(db, table) {
  const auj = jourParis();
  const L = (await db.prepare(`SELECT * FROM ${table} WHERE statut = 'attente' AND date <= ? ORDER BY date LIMIT 10`).bind(auj).all()).results || [];
  for (const x of L) {
    try {
      const p = await prog(db, x.date);
      const b = courseBrute(p, x.r, x.c);
      const arrivee = b && Array.isArray(b.c.ordreArrivee) ? b.c.ordreArrivee.flat() : [];
      if (!b || !arrivee.length) {
        if (x.date < auj) await db.prepare(`UPDATE ${table} SET statut = 'rembourse', gain = ?, detail = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'`)
          .bind(CDJ_COUT, JSON.stringify(['Course annulée ou reportée : remboursé.']), x.date).run();
        continue;
      }
      const det = await detailCourse(db, pmuDate(x.date), x.r, b.c);
      const partant = (det.partants || []).find((y) => y.n === x.n);
      const arrivee5 = JSON.stringify((det.arrivee || []).slice(0, 5));
      if (partant && partant.np) {
        await db.prepare(`UPDATE ${table} SET statut = 'rembourse', gain = ?, arrivee = ?, detail = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'`)
          .bind(CDJ_COUT, arrivee5, JSON.stringify(['Non-partant : remboursé.']), x.date).run();
        continue;
      }
      const raps = det.rapports || [];
      if (!raps.length) {
        if (x.date < auj) await db.prepare(`UPDATE ${table} SET statut = 'rembourse', gain = ?, arrivee = ?, detail = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'`)
          .bind(CDJ_COUT, arrivee5, JSON.stringify(['Rapport jamais publié par le PMU : remboursé.']), x.date).run();
        continue;
      }
      const rang = (det.arrivee || []).indexOf(x.n) + 1;
      let g = 0, pl = 0;
      for (const rap of raps) {
        if (rap.nom === 'Gagnant' && rang === 1 && (!rap.comb || rap.comb[0] === x.n)) g = Number(rap.euros) || 0;
        const mm = String(rap.nom).match(/^Placé\s+(\d+)$/);
        if (mm && +mm[1] === x.n) pl = Number(rap.euros) || 0;
      }
      if ((rang === 1 && !g) || (rang >= 2 && rang <= 3 && !pl)) continue; // rapport en attente, on réessaiera
      const gain = r2(g + pl);
      const statut = gain > 0 ? 'gagne' : 'perdu';
      await db.prepare(`UPDATE ${table} SET statut = ?, rang = ?, arrivee = ?, gain = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'`)
        .bind(statut, rang || null, arrivee5, gain, x.date).run();
    } catch (e) { /* on réessaiera au prochain passage */ }
  }
}

const ligne = (x) => x && x.statut !== 'remplace' ? {
  date: x.date, r: x.r, c: x.c, hippodrome: x.hippodrome, course: x.course, heure: x.heure,
  n: x.n, nom: x.nom, cote: x.cote || null, statut: x.statut, rang: x.rang,
  arrivee: x.arrivee ? JSON.parse(x.arrivee) : [], gain: x.gain, cout: CDJ_COUT,
  detail: x.detail ? JSON.parse(x.detail) : [],
} : null;

function blocCheval(rows, iso, demain, debut) {
  const histo = rows.map(ligne).filter(Boolean);
  const regles = histo.filter((x) => x.statut !== 'attente');
  const mise = r2(regles.length * CDJ_COUT);
  const percu = r2(regles.reduce((s, x) => s + (x.gain || 0), 0));
  return {
    debut, cout: CDJ_COUT,
    jour: histo.find((x) => x.date === iso) || null,
    prochain: histo.find((x) => x.date === demain) || null,
    periodes: (() => { const aujP = jourParis(), precP = new Date(Date.UTC(+aujP.slice(0,4), +aujP.slice(5,7)-2, 1)).toISOString().slice(0,7);
      const bp = (f) => { const L = histo.filter(f), R = L.filter((x) => x.statut !== 'attente'); const mi = r2(R.length * CDJ_COUT), pe = r2(R.reduce((s,x) => s + (x.gain || 0), 0));
        return { joues: L.length, regles: R.length, dans3: R.filter((x) => x.rang >= 1 && x.rang <= 3).length, gagnants: R.filter((x) => x.rang === 1).length, mise: mi, percu: pe, net: r2(pe - mi) }; };
      return { mois: bp((x) => x.date.slice(0,7) === aujP.slice(0,7)), moisPrecedent: bp((x) => x.date.slice(0,7) === precP), annee: bp((x) => x.date.slice(0,4) === aujP.slice(0,4)), anneePrecedente: bp((x) => x.date.slice(0,4) === String(+aujP.slice(0,4)-1)) }; })(),
    bilan: { joues: histo.length, regles: regles.length,
      dans3: regles.filter((x) => x.rang >= 1 && x.rang <= 3).length,
      gagnants: regles.filter((x) => x.rang === 1).length,
      mise, percu, net: r2(percu - mise),
      rendement: mise > 0 ? Math.round(percu / mise * 100) / 100 : null },
    historique: histo,
  };
}

// Les deux chevaux automatiques complets : cheval du Quinté et vrai cheval du
// jour, chacun avec son jour demandé, demain si déjà figé, et son bilan séparé.
// Les champs jour/prochain/bilan/historique à la racine restent ceux du cheval
// du Quinté, pour les anciens affichages.
export async function chevalJourAuto(db, iso) {
  await initChevalJour(db);
  const auj = jourParis(), demain = jourParis(1);
  for (const j of [auj, demain]) {
    try { await figerQuinte(db, j); } catch (e) { /* pas encore publié */ }
    try { await figerVraiJour(db, j); } catch (e) { /* idem */ }
  }
  try { await regler(db, 'td_cheval_jour'); } catch (e) { /* idem */ }
  try { await regler(db, 'td_vrai_cheval_jour'); } catch (e) { /* idem */ }
  const rowsQ = (await db.prepare('SELECT * FROM td_cheval_jour ORDER BY date DESC LIMIT 120').all()).results || [];
  const rowsV = (await db.prepare('SELECT * FROM td_vrai_cheval_jour ORDER BY date DESC LIMIT 120').all()).results || [];
  const quinte = blocCheval(rowsQ, iso, demain, CDJ_DEBUT);
  const vrai = blocCheval(rowsV, iso, demain, VCDJ_DEBUT);
  vrai.coteMin = VCDJ_COTE_MIN;
  return { ...quinte, quinte, vrai };
}
