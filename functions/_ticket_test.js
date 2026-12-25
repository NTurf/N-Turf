// TICKET TEST DE BRUNO (25/12/2026) — un seul ticket, règle gelée 100 courses, bilan public transparent.
// Né de l'audit du fichier Excel Quinté de Bruno : le signal existe, le blocage venait de la fabrication
// du ticket (trop de lignes, trop de jeux en parallèle, mises qui explosent).
// Règle gelée : Multi en 4 combiné, 6 premiers du classement commun du fichier (TCR + ALGO + PERSO +
// tableau lignes A-D, déjà publiés chaque jour sur le site avec le Quinté), Flexi 25 % :
// 15 combinaisons × 0,75 € = 11,25 € par course, à titre d'étude, aucun argent réel engagé par le site.
// Le ticket du jour est figé en base à sa première consultation avant le départ (jamais après, jamais
// modifié ensuite), puis réglé automatiquement avec les rapports officiels PMU, comme La Balançoire
// (même moteur evaluer() : Mini Multi reconnu, non-partants faisant descendre la combinaison d'un cran).
import { lireContenu } from './_auth.js';
import { detailCourse } from './_pmu.js';
import { prog, courseBrute, evaluer, jourParis } from './_jeu.js';

export const TEST_DEBUT = '2026-12-26'; // premier Quinté testé : le lendemain de la publication, rien de rétroactif
export const TEST_COURSES = 100;
export const TEST_COUT = 11.25; // 15 combinaisons × 0,75 € (Flexi 25 %)
const MISE_COMB = 0.75;
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

// Classement commun du fichier N-Turf (TCR 8 + ALGO 8 + PERSO 8 + tableau LA-LD) :
// plus de sources d'abord, puis meilleur rang moyen. Même calcul que le suivi privé du banc.
export function classementCommun(q) {
  const pos = new Map();
  const ajoute = (h, r) => { h = +h; if (!(h > 0)) return; if (!pos.has(h)) pos.set(h, []); pos.get(h).push(r); };
  const ap = (q && q.approches) || {};
  for (const L of [(ap.TCR && ap.TCR.selection) || [], (ap.ALGO && ap.ALGO.selection) || [], (q && q.perso) || []]) {
    const vu = new Set(); let r = 0;
    for (const h of L) { if (r >= 8) break; if (vu.has(+h) || !(+h > 0)) continue; vu.add(+h); r++; ajoute(h, r); }
  }
  const tab = new Map();
  for (const k of ['A', 'B', 'C', 'D']) { const vu = []; for (const h of ((q && q.lignes && q.lignes[k]) || [])) { if (+h > 0 && !vu.includes(+h)) vu.push(+h); } vu.forEach((h, i) => { if (!tab.has(h) || i + 1 < tab.get(h)) tab.set(h, i + 1); }); }
  for (const [h, r] of tab) ajoute(h, r);
  return [...pos.keys()].map((h, i) => ({ h, i, n: pos.get(h).length, m: pos.get(h).reduce((s, x) => s + x, 0) / pos.get(h).length }))
    .sort((a, b) => b.n - a.n || a.m - b.m || a.i - b.i).map((x) => x.h);
}

let pret = false;
export async function initTicketTest(db) {
  if (pret) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS td_ticket_test (date TEXT PRIMARY KEY, r INTEGER, c INTEGER,
    hippodrome TEXT, course TEXT, heure INTEGER, chevaux TEXT, noms TEXT, cout REAL NOT NULL DEFAULT 11.25,
    statut TEXT NOT NULL DEFAULT 'attente', arrivee TEXT, gain REAL, detail TEXT,
    cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT)`).run();
  pret = true;
}

const ligne = (x) => x ? { date: x.date, r: x.r, c: x.c, hippodrome: x.hippodrome, course: x.course, heure: x.heure,
  chevaux: JSON.parse(x.chevaux || '[]'), noms: JSON.parse(x.noms || '{}'), cout: x.cout, statut: x.statut,
  arrivee: x.arrivee ? JSON.parse(x.arrivee) : [], gain: x.gain, detail: x.detail ? JSON.parse(x.detail) : [], cree: x.cree } : null;

// Fige le ticket d'un jour (aujourd'hui ou demain, avant le départ, Quinté publié par Bruno comme d'habitude).
// Aucun geste en plus pour Bruno : la sélection vient du classement commun déjà publié avec son Quinté.
async function figer(db, iso) {
  if (iso < TEST_DEBUT) return;
  const deja = await db.prepare('SELECT date FROM td_ticket_test WHERE date = ?').bind(iso).first();
  if (deja) return;
  const n = await db.prepare("SELECT COUNT(*) AS n FROM td_ticket_test WHERE statut != 'abandon'").first();
  if (n && n.n >= TEST_COURSES) return; // les 100 courses sont jouées : le test est terminé, on ne prolonge pas en douce
  const q = await lireContenu(db, 'quinte-' + iso);
  if (!q) return; // Quinté du jour pas encore publié
  const p = await prog(db, iso);
  let cible = null;
  for (const re of (p && p.programme && p.programme.reunions) || []) for (const c of re.courses || []) {
    if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) cible = { re, c };
  }
  if (!cible) return;
  const { re, c } = cible;
  if (!c.heureDepart || Date.now() > c.heureDepart - 5 * 60000) return; // jamais figé après le départ : pas de triche possible
  const det = await detailCourse(db, pmuDate(iso), re.numOfficiel, c);
  const partants = (det.partants || []).filter((x) => !x.np);
  const ok = new Set(partants.map((x) => x.n));
  const chevaux = classementCommun(q).filter((h) => ok.has(h)).slice(0, 6);
  const noms = {}; partants.forEach((x) => { noms[x.n] = x.nom; });
  const hippo = (re.hippodrome && (re.hippodrome.libelleCourt || re.hippodrome.libelleLong)) || '';
  if (chevaux.length < 6) { // sélection ambiguë : course abandonnée, écrite noir sur blanc, pas comptée dans les 100
    await db.prepare(`INSERT OR IGNORE INTO td_ticket_test (date, r, c, hippodrome, course, heure, chevaux, noms, cout, statut, detail)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'abandon', ?)`)
      .bind(iso, re.numOfficiel, c.numOrdre, hippo, c.libelle || '', c.heureDepart, JSON.stringify(chevaux), JSON.stringify(noms),
        JSON.stringify(['Course abandonnée : moins de 6 chevaux distincts partants dans le classement commun.'])).run();
    return;
  }
  await db.prepare(`INSERT OR IGNORE INTO td_ticket_test (date, r, c, hippodrome, course, heure, chevaux, noms, cout, statut)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'attente')`)
    .bind(iso, re.numOfficiel, c.numOrdre, hippo, c.libelle || '', c.heureDepart, JSON.stringify(chevaux), JSON.stringify(noms), TEST_COUT).run();
}

// Règle les tickets en attente dont la course est courue, aux rapports officiels. Anti-double : la mise à
// jour ne touche que les lignes encore « attente », un ticket ne peut jamais être compté deux fois.
async function regler(db) {
  const auj = jourParis();
  const L = (await db.prepare("SELECT * FROM td_ticket_test WHERE statut = 'attente' AND date <= ? ORDER BY date LIMIT 10").bind(auj).all()).results || [];
  for (const x of L) {
    try {
      const p = await prog(db, x.date);
      const b = courseBrute(p, x.r, x.c);
      const arrivee = b && Array.isArray(b.c.ordreArrivee) ? b.c.ordreArrivee.flat() : [];
      if (!b || !arrivee.length) {
        if (x.date < auj) await db.prepare("UPDATE td_ticket_test SET statut = 'rembourse', gain = cout, detail = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'")
          .bind(JSON.stringify(['Course annulée ou reportée : ticket remboursé.']), x.date).run();
        continue;
      }
      const det = await detailCourse(db, pmuDate(x.date), x.r, b.c);
      if ((!det.rapports || !det.rapports.length) && x.date >= auj) continue; // rapports pas encore publiés
      det.rapports = det.rapports || [];
      let e = evaluer({ t: 'MU', en: 4, formule: 'combine', chevaux: JSON.parse(x.chevaux || '[]'), mise: MISE_COMB }, det);
      if (!e && x.date < auj) e = { gains: x.cout, detail: ['Rapport jamais publié par le PMU : remboursé'] };
      if (!e) continue; // combinaison gagnante, rapport en attente : on réessaiera
      const gain = r2(e.gains);
      const statut = gain > 0 ? (gain === x.cout && e.detail.every((d) => /rembours/i.test(d)) ? 'rembourse' : 'gagne') : 'perdu';
      const detail = (e.detail || []).map((d) => String(d).replace(/ neurones/g, ' €'));
      await db.prepare("UPDATE td_ticket_test SET statut = ?, gain = ?, arrivee = ?, detail = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'")
        .bind(statut, gain, JSON.stringify((det.arrivee || []).slice(0, 5)), JSON.stringify(detail), x.date).run();
    } catch (e) { /* on réessaiera au prochain passage */ }
  }
}

// Le ticket test complet : ticket du jour demandé, historique, bilan transparent.
export async function ticketTest(db, iso) {
  await initTicketTest(db);
  const auj = jourParis(), demain = jourParis(1);
  for (const j of [auj, demain]) { try { await figer(db, j); } catch (e) { /* Quinté pas encore publié ou programme muet */ } }
  try { await regler(db); } catch (e) { /* idem */ }
  const rows = (await db.prepare('SELECT * FROM td_ticket_test ORDER BY date DESC LIMIT 120').all()).results || [];
  const histo = rows.map(ligne);
  const joues = histo.filter((t) => t.statut !== 'abandon');
  const regles = joues.filter((t) => t.statut !== 'attente');
  const mise = r2(regles.reduce((s, t) => s + t.cout, 0));
  const percu = r2(regles.reduce((s, t) => s + (t.gain || 0), 0));
  return {
    debut: TEST_DEBUT, objectif: TEST_COURSES, cout: TEST_COUT, aujourdhui: auj,
    ticket: histo.find((t) => t.date === iso) || null,
    prochain: histo.find((t) => t.date === demain) || null,
    bilan: { joues: joues.length, regles: regles.length, touches: regles.filter((t) => t.statut === 'gagne').length,
      abandons: histo.filter((t) => t.statut === 'abandon').length,
      mise, percu, net: r2(percu - mise), rendement: mise > 0 ? Math.round(percu / mise * 100) / 100 : null,
      termine: joues.length >= TEST_COURSES },
    historique: histo,
  };
}
