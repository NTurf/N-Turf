// CHEVAL DU JOUR N-TURF (26/12/2026, Bruno) : dans le Ticket de Bruno, en plus des trois
// approches du ticket test. Critère de Bruno : le cheval ayant le maximum de chances
// d'être dans les trois. Sans manipulation : si Bruno n'a rien choisi à la main
// (extras.cheval des tickets du jour), le site remplit tout seul à sa publication
// habituelle, figé avant le départ, jamais modifié ensuite, bilan séparé de son
// choix personnel (1 € gagnant + 1 € placé, comme son cheval du jour manuel).
// Candidat interne le plus solide mesuré dans les 3 (archive 264 courses, jamais
// affiché publiquement, aucune promesse) ; repli course par course les jours sans
// Quinté utilisable : 1er de la synthèse, accord fort et trot d'abord.
// Si Bruno choisit ensuite à la main avant le départ, son choix remplace l'automatique
// (ligne « remplace », hors bilan) : le choix personnel de Bruno prime toujours.
import { lireContenu } from './_auth.js';
import { detailCourse } from './_pmu.js';
import { prog, courseBrute, jourParis } from './_jeu.js';
import { recalculerQuinte } from './_quinte.js';
import { classementCommun } from './_ticket_test.js';
import { cpcDuJour, coursesDe } from './_banc_marqueurs.js';

export const CDJ_DEBUT = '2026-12-26'; // rien de rétroactif
export const CDJ_COUT = 2; // 1 € gagnant + 1 € placé
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

let pret = false;
export async function initChevalJour(db) {
  if (pret) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS td_cheval_jour (date TEXT PRIMARY KEY, r INTEGER, c INTEGER,
    hippodrome TEXT, course TEXT, heure INTEGER, n INTEGER, nom TEXT,
    statut TEXT NOT NULL DEFAULT 'attente', rang INTEGER, arrivee TEXT, gain REAL, detail TEXT,
    cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT)`).run();
  pret = true;
}

// Le choix personnel de Bruno ce jour-là (saisi à la main avec ses tickets), ou null.
async function choixManuel(db, iso) {
  try {
    const t = await lireContenu(db, 'tickets-' + iso);
    const k = t && t.extras && t.extras.cheval;
    return k && +k.n > 0 ? k : null;
  } catch (e) { return null; }
}

// Candidat depuis le Quinté publié par Bruno : le plus solide mesuré dans les 3 d'abord.
async function candidatQuinte(db, iso) {
  const q = await lireContenu(db, 'quinte-' + iso);
  if (!q || !q.lignes) return null;
  const m = recalculerQuinte(JSON.parse(JSON.stringify(q)));
  const ordre = [];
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
  const parNum = new Map(partants.map((x) => [x.n, x]));
  const n = [...new Set(ordre.map(Number))].find((x) => parNum.has(x));
  if (!n) return null;
  return { r: re.numOfficiel, c: c.numOrdre, hippodrome: (re.hippodrome && (re.hippodrome.libelleCourt || re.hippodrome.libelleLong)) || '',
    course: c.libelle || '', heure: c.heureDepart, n, nom: parNum.get(n).nom || '' };
}

// Repli course par course : 1er de la synthèse publiée, accord fort et trot d'abord,
// course pas encore partie. Aucun geste pour Bruno : sa publication habituelle suffit.
async function candidatCpc(db, iso) {
  const d = await cpcDuJour(db, iso);
  if (!d) return null;
  const maintenant = Date.now();
  const L = coursesDe(d).filter((v) => v.reunion && v.heure && maintenant <= v.heure - 5 * 60000 && v.top3.length && v.top3[0].n);
  if (!L.length) return null;
  L.sort((a, b) => ((b.accord === 'fort') - (a.accord === 'fort')) || ((b.trot) - (a.trot)) || a.heure - b.heure);
  const v = L[0];
  return { r: v.reunion, c: v.course, hippodrome: v.hippo, course: v.libelle, heure: v.heure, n: v.top3[0].n, nom: v.top3[0].nom || '' };
}

// Fige le cheval du jour automatique d'un jour (aujourd'hui ou demain), avant le départ.
async function figer(db, iso) {
  if (iso < CDJ_DEBUT) return;
  const deja = await db.prepare('SELECT date, statut, heure FROM td_cheval_jour WHERE date = ?').bind(iso).first();
  if (await choixManuel(db, iso)) {
    // le choix personnel de Bruno prime : l'automatique pas encore réglé sort du bilan
    if (deja && deja.statut === 'attente')
      await db.prepare("UPDATE td_cheval_jour SET statut = 'remplace' WHERE date = ? AND statut = 'attente'").bind(iso).run();
    return;
  }
  if (deja) return;
  const cand = (await candidatQuinte(db, iso).catch(() => null)) || (await candidatCpc(db, iso).catch(() => null));
  if (!cand) return; // rien de publié avant le départ : pas de cheval du jour ce jour-là, sans rattrapage
  await db.prepare(`INSERT OR IGNORE INTO td_cheval_jour (date, r, c, hippodrome, course, heure, n, nom, statut)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'attente')`)
    .bind(iso, cand.r, cand.c, cand.hippodrome, cand.course, cand.heure, cand.n, cand.nom).run();
}

// Figement à la publication habituelle de Bruno (Quinté, course par course, bascule).
export async function figerChevalJour(db, iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return;
  await initChevalJour(db);
  await figer(db, iso);
}

// Règle les chevaux du jour en attente, aux rapports officiels. Anti-double sur le statut.
// Une combinaison gagnante sans rapport n'est jamais comptée perdante (règle n° 3).
async function regler(db) {
  const auj = jourParis();
  const L = (await db.prepare("SELECT * FROM td_cheval_jour WHERE statut = 'attente' AND date <= ? ORDER BY date LIMIT 10").bind(auj).all()).results || [];
  for (const x of L) {
    try {
      const p = await prog(db, x.date);
      const b = courseBrute(p, x.r, x.c);
      const arrivee = b && Array.isArray(b.c.ordreArrivee) ? b.c.ordreArrivee.flat() : [];
      if (!b || !arrivee.length) {
        if (x.date < auj) await db.prepare("UPDATE td_cheval_jour SET statut = 'rembourse', gain = ?, detail = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'")
          .bind(CDJ_COUT, JSON.stringify(['Course annulée ou reportée : remboursé.']), x.date).run();
        continue;
      }
      const det = await detailCourse(db, pmuDate(x.date), x.r, b.c);
      const partant = (det.partants || []).find((y) => y.n === x.n);
      const arrivee5 = JSON.stringify((det.arrivee || []).slice(0, 5));
      if (partant && partant.np) {
        await db.prepare("UPDATE td_cheval_jour SET statut = 'rembourse', gain = ?, arrivee = ?, detail = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'")
          .bind(CDJ_COUT, arrivee5, JSON.stringify(['Non-partant : remboursé.']), x.date).run();
        continue;
      }
      const raps = det.rapports || [];
      if (!raps.length) {
        if (x.date < auj) await db.prepare("UPDATE td_cheval_jour SET statut = 'rembourse', gain = ?, arrivee = ?, detail = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'")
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
      await db.prepare("UPDATE td_cheval_jour SET statut = ?, rang = ?, arrivee = ?, gain = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'")
        .bind(statut, rang || null, arrivee5, gain, x.date).run();
    } catch (e) { /* on réessaiera au prochain passage */ }
  }
}

const ligne = (x) => x && x.statut !== 'remplace' ? {
  date: x.date, r: x.r, c: x.c, hippodrome: x.hippodrome, course: x.course, heure: x.heure,
  n: x.n, nom: x.nom, statut: x.statut, rang: x.rang,
  arrivee: x.arrivee ? JSON.parse(x.arrivee) : [], gain: x.gain, cout: CDJ_COUT,
  detail: x.detail ? JSON.parse(x.detail) : [],
} : null;

// Le cheval du jour automatique complet : celui du jour demandé, demain si déjà figé, bilan séparé.
export async function chevalJourAuto(db, iso) {
  await initChevalJour(db);
  const auj = jourParis(), demain = jourParis(1);
  for (const j of [auj, demain]) { try { await figer(db, j); } catch (e) { /* pas encore publié */ } }
  try { await regler(db); } catch (e) { /* idem */ }
  const rows = (await db.prepare('SELECT * FROM td_cheval_jour ORDER BY date DESC LIMIT 120').all()).results || [];
  const histo = rows.map(ligne).filter(Boolean);
  const regles = histo.filter((x) => x.statut !== 'attente');
  const mise = r2(regles.length * CDJ_COUT);
  const percu = r2(regles.reduce((s, x) => s + (x.gain || 0), 0));
  return {
    debut: CDJ_DEBUT, cout: CDJ_COUT,
    jour: histo.find((x) => x.date === iso) || null,
    prochain: histo.find((x) => x.date === demain) || null,
    bilan: { joues: histo.length, regles: regles.length,
      dans3: regles.filter((x) => x.rang >= 1 && x.rang <= 3).length,
      gagnants: regles.filter((x) => x.rang === 1).length,
      mise, percu, net: r2(percu - mise),
      rendement: mise > 0 ? Math.round(percu / mise * 100) / 100 : null },
    historique: histo,
  };
}
