// Quinté de Bruno (25/12/2026) : tout se recalcule depuis les lignes A-D bien remplies.
// Définitions internes écrites une fois, jamais affichées publiquement (règle de Bruno) :
// citations sur les 32 cases A-D doublons compris ; croisements = communs d'abord dans
// l'ordre de la première ligne, puis le reste en numéros croissants ; Rang+4 = un départ
// par commun, cible 4 rangs plus loin (compter 5 en incluant le commun) ; Rang+5 suivi
// à part quand un seul commun ; signal = présent A et C, absent B et D ; esseule fort =
// cité 1 fois côté A/C, faible côté B/D ; mini LA-LB = communs + 1er Rang+4 (+ 2e Rang+4
// dans la variante « avec le 3 ») ; mini LC-LD = communs + 1er du reste + Rang+4 (+ dernier
// de la liste dans la variante « avec le dernier »). Suivi gelé privé : figé avant le départ
// à la publication ou à la bascule, bilan à 100 courses, verdict à 200, aucune retouche,
// aucun rattrapage (une course publiée après le départ n'entre pas dans le suivi).
import { BASE, cache, get, preparer, detailCourse } from './_pmu.js';
import { slug, cleCheval } from './_annuaire.js';

export const QUINTE_DEBUT = '2026-12-26';
export const QUINTE_SEUILS = [100, 200];
const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const uniq = (a) => [...new Set(a)];
export const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '');
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

// 29/12/2026 au soir (Bruno) : la cote midi du Quinté de demain était déjà
// remplie la veille. Elle ne doit exister qu'à partir de midi, heure de
// Paris, le jour même de la course. Avant, on la retire partout, y compris
// d'une journée déjà gardée, pour qu'elle ne réapparaisse pas à midi avec
// les cotes de la veille.
export function coteMidiDisponible(date, maintenant = new Date()) {
  const iso = isoDe(date);
  if (!iso) return false;
  const morceaux = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(maintenant).map((p) => [p.type, p.value]));
  const jourParis = morceaux.year + '-' + morceaux.month + '-' + morceaux.day;
  return iso < jourParis || (iso === jourParis && Number(morceaux.hour) >= 12);
}
export function retirerCoteMidiAvantMidi(d, maintenant = new Date()) {
  if (!d || coteMidiDisponible(d.date, maintenant)) return false;
  let retire = false;
  for (const cle of ['cotesMidi', 'classementCoteMidi', 'ticketMidi']) {
    if (Array.isArray(d[cle]) && d[cle].length) retire = true;
    d[cle] = [];
  }
  if (d.calcul && Array.isArray(d.calcul.cotesMidi) && d.calcul.cotesMidi.length) retire = true;
  if (d.calcul) d.calcul.cotesMidi = [];
  return retire;
}

function croisement(X, Y) {
  const communs = uniq(X.filter((n) => Y.includes(n)));
  const reste = uniq([...X, ...Y].filter((n) => !communs.includes(n))).sort((a, b) => a - b);
  const liste = [...communs, ...reste];
  const rang4 = communs.map((n) => liste[liste.indexOf(n) + 4]).filter(Boolean);
  const rang5 = communs.length === 1 ? [liste[liste.indexOf(communs[0]) + 5]].filter(Boolean) : [];
  return { communs, reste, liste, rang4, rang5, dernier: liste.length ? liste[liste.length - 1] : null };
}

// Recalcule citations et communs (affichés comme avant, corrigés) et renvoie les marqueurs privés.
export function recalculerQuinte(d) {
  const L = (d && d.lignes) || {};
  const A = nums(L.A), B = nums(L.B), C = nums(L.C), D = nums(L.D);
  const compte = new Map(), ordre = [];
  for (const n of [...A, ...B, ...C, ...D]) {
    if (!compte.has(n)) ordre.push(n);
    compte.set(n, (compte.get(n) || 0) + 1);
  }
  const uneBrut = ordre.filter((n) => compte.get(n) === 1);
  const une = [...uneBrut.filter((n) => A.includes(n) || C.includes(n)), ...uneBrut.filter((n) => !A.includes(n) && !C.includes(n))];
  const doublons = ordre.filter((n) => compte.get(n) === 2);
  const plus = ordre.filter((n) => compte.get(n) >= 3)
    .map((n) => ({ n, fois: compte.get(n) })).sort((x, y) => y.fois - x.fois || ordre.indexOf(x.n) - ordre.indexOf(y.n));
  const ab = croisement(A, B), cd = croisement(C, D);
  const max = Math.max(0, ...compte.values());
  const plusCites = ordre.filter((n) => compte.get(n) === max);
  const tcr = nums(d && d.approches && d.approches.TCR && d.approches.TCR.selection);
  const miniAB = uniq([...ab.communs, ...ab.rang4.slice(0, 1)]);
  const miniAB3 = uniq([...ab.communs, ...ab.rang4.slice(0, 2)]);
  const miniCDsans = uniq([...cd.communs, ...cd.reste.slice(0, 1), ...cd.rang4.slice(0, 1)]);
  const miniCD = uniq([...miniCDsans, ...(cd.dernier ? [cd.dernier] : [])]);
  const marqueurs = {
    citations: { une, doublons, plus },
    frequences: Object.fromEntries([...compte.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])),
    plusCiteUnique: plusCites.length === 1 ? plusCites[0] : null,
    frequence7: ordre.filter((n) => compte.get(n) >= 7),
    ab, cd,
    signal: uniq(A.filter((n) => C.includes(n) && !B.includes(n) && !D.includes(n))),
    esseuleFort: une.filter((n) => A.includes(n) || C.includes(n)),
    esseuleFaible: une.filter((n) => !A.includes(n) && !C.includes(n)),
    tcr1: tcr[0] || null,
    tcr1DansC14: tcr.length ? C.slice(0, 4).includes(tcr[0]) : null,
    miniAB, miniAB3, miniCD, miniCDsans,
    reunionMinis: uniq([...miniAB, ...miniCD]),
    reunionMinis3: uniq([...miniAB3, ...miniCD]),
    dernierCD: cd.dernier,
  };
  if (d) {
    d.citations = marqueurs.citations;
    d.communs = { ab: ab.liste, abR4: ab.rang4, cd: cd.liste, cdR4: cd.rang4, tierce: nums(d.communs && d.communs.tierce) };
  }
  return marqueurs;
}

// Écarts entre ce que le fichier affichait et le recalcul (pour la confirmation courte).
export function ecartsQuinte(avant, d) {
  const meme = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
  let n = 0;
  const c0 = (avant && avant.citations) || {}, c1 = d.citations || {};
  if (!meme(c0.une, c1.une)) n++;
  if (!meme(c0.doublons, c1.doublons)) n++;
  if (!meme((c0.plus || []).map((x) => x.n + 'x' + x.fois), (c1.plus || []).map((x) => x.n + 'x' + x.fois))) n++;
  const m0 = (avant && avant.communs) || {}, m1 = d.communs || {};
  for (const k of ['ab', 'abR4', 'cd', 'cdR4']) if (!meme(m0[k], m1[k])) n++;
  return n;
}

let pret = false;
export async function initQuinte(db) {
  if (pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS quinte_prive (date TEXT PRIMARY KEY, data TEXT NOT NULL,
      maj TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS quinte_suivi (date TEXT PRIMARY KEY, heure INTEGER,
      reunion INTEGER, course INTEGER, hippo TEXT, marqueurs TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'attente', arrivee TEXT, rapports TEXT,
      cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT)`),
  ]);
  pret = true;
}

async function priveLire(db, iso) {
  try {
    const r = await db.prepare('SELECT data FROM quinte_prive WHERE date = ?').bind(iso).first();
    return r ? JSON.parse(r.data) : null;
  } catch (e) { return null; }
}

// Historique driver depuis l'annuaire du site, courses d'avant le jour seulement.
async function historiqueDriver(db, iso, nom, monte) {
  if (!nom || !monte) return { dejaGagnant: null, changement: null };
  try {
    const rows = ((await db.prepare(
      `SELECT jour, monte, place FROM an_partants WHERE cheval IN (?, ?) AND jour < ?
       ORDER BY jour DESC LIMIT 5`).bind(nom, cleCheval(nom), iso).all()).results) || [];
    if (!rows.length) return { dejaGagnant: null, changement: null };
    const id = slug('jockey', monte);
    return {
      dejaGagnant: rows.some((r) => r.monte === id && r.place === 1),
      changement: rows[0].monte ? rows[0].monte !== id : null,
    };
  } catch (e) { return { dejaGagnant: null, changement: null }; }
}

// Cases colorées des lignes A-D (27/12/2026) : elles viennent du classement de la
// page « Score » du fichier de Bruno, lu à l'import du fichier. Une journée saisie
// sur le site (Quinté téléphone) n'a pas cette page : on reprend alors le dernier
// classement Score connu, celui de la dernière journée publiée depuis le fichier,
// pour que les cases restent colorées comme avant. Rien n'est inventé : sans aucun
// Score connu, les cases restent blanches.
const scoreValide = (s) => Array.isArray(s) && s.length >= 5
  && s.slice(0, 5).every((p) => p && ['A', 'B', 'C', 'D'].every((L) => Array.isArray(p[L]) && p[L].length >= 8));
export async function completerScoreQuinte(db, d) {
  if (!db || !d || scoreValide(d.score)) return d;
  const iso = isoDe(d.date);
  try {
    const rows = ((await db.prepare(
      "SELECT cle, data FROM contenu WHERE cle LIKE 'quinte-____-__-__'"
      + (iso ? ' AND cle <= ?' : '') + ' ORDER BY cle DESC LIMIT 120')
      .bind(...(iso ? ['quinte-' + iso] : [])).all()).results) || [];
    for (const r of rows) {
      let q; try { q = JSON.parse(r.data); } catch (e) { continue; }
      if (scoreValide(q && q.score)) {
        d.score = q.score;
        if (q.scoreCourses) d.scoreCourses = q.scoreCourses;
        break;
      }
    }
  } catch (e) { /* pas de Score connu : cases blanches, comme avant l'import du fichier */ }
  return d;
}

// Enrichissement aspiré : la course Quinté+ du programme, partants complets, cotes
// rafraîchies avant le départ et jamais réécrites après (on reprend la cote figée).
export async function enrichirQuinte(db, d) {
  const marqueurs = recalculerQuinte(d);
  const iso = isoDe(d && d.date);
  await completerScoreQuinte(db, d);
  const resume = { courses: 1, marqueurs: 1, ecarts: 0, drivers: 0, cotes: 0, enrichi: false, suivi: false };
  if (!iso) return { marqueurs, prive: null, resume };
  await initQuinte(db);
  const ancien = await priveLire(db, iso);
  const anciennesCotes = new Map(((ancien && ancien.chevaux) || []).filter((x) => x.cote > 0).map((x) => [x.n, x]));
  let prive = { date: iso, marqueurs, saisie: d, course: (ancien && ancien.course) || null, chevaux: (ancien && ancien.chevaux) || [] };
  try {
    await preparer(db);
    const dp = pmuDate(iso);
    const prog = await cache(db, 'prog-' + dp, 600, () => get(`${BASE}/${dp}`));
    let trouve = null;
    for (const reu of (prog && prog.programme && prog.programme.reunions) || []) {
      const c = (reu.courses || []).find((x) => (x.paris || []).some((p) => p.codePari === 'QUINTE_PLUS'));
      if (c) { trouve = { reu, c }; break; }
    }
    if (trouve) {
      const det = await detailCourse(db, dp, trouve.reu.numOfficiel, trouve.c);
      let bruts = {};
      try {
        const parts = await cache(db, `part-${dp}-R${trouve.reu.numOfficiel}C${trouve.c.numOrdre}`, 1800,
          () => get(`${BASE}/${dp}/R${trouve.reu.numOfficiel}/C${trouve.c.numOrdre}/participants`));
        for (const p of (parts && parts.participants) || []) bruts[p.numPmu] = p;
      } catch (e) { bruts = {}; }
      const maintenant = Date.now(), parti = det.heure && det.heure <= maintenant;
      const chevaux = [];
      for (const p of det.partants || []) {
        const b = bruts[p.n] || {}, g = b.gainsParticipant || {}, avant = anciennesCotes.get(p.n);
        let cote = null, coteFigeeLe = null;
        if (!parti && p.cote > 0) { cote = p.cote; coteFigeeLe = new Date(maintenant).toISOString(); }
        else if (avant) { cote = avant.cote; coteFigeeLe = avant.coteFigeeLe || null; }
        else { const f = (d.cotes || []).find((x) => x.n === p.n); if (f && f.cote > 0) cote = f.cote; }
        if (cote) resume.cotes++;
        if (p.monte) resume.drivers++;
        chevaux.push({
          n: p.n, nom: p.nom || b.nom || '', np: !!p.np, cote, coteFigeeLe,
          monte: p.monte || '', entr: p.entr || '', age: p.age || null, sexe: p.sexe || '',
          fer: p.fer || '', oeil: p.oeil || '', corde: p.corde || null, recul: p.recul || 0,
          poids: p.poids || null, musique: p.musique || '',
          gains: g.gainsCarriere ? Math.round(g.gainsCarriere / 100) : null,
          gainsAnnee: g.gainsAnneeEnCours ? Math.round(g.gainsAnneeEnCours / 100) : null,
          courses: b.nombreCourses || null, victoires: b.nombreVictoires || null, places: b.nombrePlaces || null,
        });
      }
      prive = {
        date: iso, marqueurs, saisie: d, chevaux,
        course: {
          reunion: trouve.reu.numOfficiel, course: trouve.c.numOrdre,
          hippo: (trouve.reu.hippodrome && (trouve.reu.hippodrome.libelleCourt || trouve.reu.hippodrome.libelleLong)) || '',
          libelle: det.libelle || '', heure: det.heure || null, discipline: det.discipline || '',
          specialite: det.specialite || '', distance: det.distance || null,
          allocation: det.allocation || null, corde: det.corde || '',
          partants: chevaux.filter((x) => !x.np).length,
        },
      };
      resume.enrichi = true;
      // cotes actualisées affichées comme avant (cotes du matin), seulement avant le départ
      if (!parti) {
        const cotes = chevaux.filter((x) => x.cote > 0).map((x) => ({ n: x.n, cote: x.cote }));
        if (cotes.length) d.cotes = cotes;
      }
      // marqueurs driver (privés)
      const parNum = new Map(chevaux.map((x) => [x.n, x]));
      const hist = new Map();
      const aTester = uniq([...marqueurs.ab.rang4, ...marqueurs.cd.rang4, ...marqueurs.signal,
        ...Object.keys(marqueurs.frequences).map(Number)]);
      for (const n of aTester) {
        const ch = parNum.get(n);
        if (ch) hist.set(n, await historiqueDriver(db, iso, ch.nom, ch.monte));
      }
      const trot = /ATTELE|MONTE/i.test(det.discipline || '');
      marqueurs.driver = {
        rang4DejaGagnant: uniq([...marqueurs.ab.rang4, ...marqueurs.cd.rang4])
          .filter((n) => hist.get(n) && hist.get(n).dejaGagnant === true),
        outsiderCiteDejaGagnant: aTester.filter((n) => {
          const ch = parNum.get(n);
          return ch && ch.cote > 10 && hist.get(n) && hist.get(n).dejaGagnant === true;
        }),
        signalUniqueChangement: marqueurs.signal.length === 1
          && !!(hist.get(marqueurs.signal[0]) && hist.get(marqueurs.signal[0]).changement === true),
        entraineurDriverTrot: trot ? chevaux.filter((x) => x.monte && x.entr
          && slug('jockey', x.monte).slice(4) === slug('entraineur', x.entr).slice(4)).map((x) => x.n) : [],
      };
      prive.marqueurs = marqueurs;
    }
  } catch (e) { /* enrichissement au prochain import ou à la bascule */ }
  await db.prepare(`INSERT INTO quinte_prive (date, data, maj) VALUES (?, ?, datetime('now'))
    ON CONFLICT(date) DO UPDATE SET data = excluded.data, maj = excluded.maj`)
    .bind(iso, JSON.stringify(prive)).run();
  resume.suivi = await figerSuiviQuinte(db, prive);
  return { marqueurs, prive, resume };
}

// Figement du suivi gelé : avant le départ seulement, jamais de rattrapage.
export async function figerSuiviQuinte(db, prive) {
  if (!prive || !prive.course || prive.date < QUINTE_DEBUT) return false;
  const heure = prive.course.heure;
  if (!heure || Date.now() > heure - 5 * 60000) return false;
  await initQuinte(db);
  await db.prepare(`INSERT INTO quinte_suivi (date, heure, reunion, course, hippo, marqueurs, statut)
    VALUES (?, ?, ?, ?, ?, ?, 'attente')
    ON CONFLICT(date) DO UPDATE SET heure = excluded.heure, reunion = excluded.reunion,
      course = excluded.course, hippo = excluded.hippo, marqueurs = excluded.marqueurs
    WHERE quinte_suivi.statut = 'attente'`)
    .bind(prive.date, heure, prive.course.reunion, prive.course.course, prive.course.hippo,
      JSON.stringify(prive.marqueurs)).run();
  return true;
}

// Archive corrigée : recalcul + stockage privé sans doublon (une ligne par date).
export async function stockerArchiveQuinte(db, d) {
  const avant = JSON.parse(JSON.stringify({ citations: d.citations || null, communs: d.communs || null }));
  const marqueurs = recalculerQuinte(d);
  const iso = isoDe(d.date);
  if (!iso) return { ok: false, ecarts: 0 };
  await initQuinte(db);
  const ancien = await priveLire(db, iso);
  const prive = {
    date: iso, marqueurs, saisie: d,
    course: (ancien && ancien.course) || null,
    chevaux: (ancien && ancien.chevaux && ancien.chevaux.length) ? ancien.chevaux
      : (d.cotes || []).map((x) => ({ n: x.n, cote: x.cote })),
    arrivee: nums(d.arrivee), rapports: d.rapports || {},
  };
  await db.prepare(`INSERT INTO quinte_prive (date, data, maj) VALUES (?, ?, datetime('now'))
    ON CONFLICT(date) DO UPDATE SET data = excluded.data, maj = excluded.maj`)
    .bind(iso, JSON.stringify(prive)).run();
  return { ok: true, ecarts: ecartsQuinte(avant, d), nouveau: !ancien };
}

async function reglerSuivi(db, auj) {
  const L = ((await db.prepare(
    "SELECT * FROM quinte_suivi WHERE statut = 'attente' AND date <= ? ORDER BY date LIMIT 20")
    .bind(auj).all()).results) || [];
  for (const x of L) {
    try {
      await preparer(db);
      const dp = pmuDate(x.date);
      const prog = await cache(db, 'prog-' + dp, 600, () => get(`${BASE}/${dp}`));
      const reu = ((prog && prog.programme && prog.programme.reunions) || []).find((r) => r.numOfficiel === x.reunion);
      const c = reu && (reu.courses || []).find((k) => k.numOrdre === x.course);
      const arrivee = c && Array.isArray(c.ordreArrivee) ? c.ordreArrivee.flat().map(Number) : [];
      if (!c || arrivee.length < 2) {
        if (x.date < auj) await db.prepare(
          "UPDATE quinte_suivi SET statut = 'annule', regle = datetime('now') WHERE date = ? AND statut = 'attente'")
          .bind(x.date).run();
        continue;
      }
      const det = await detailCourse(db, dp, x.reunion, c);
      const rap = (nom) => { const r = (det.rapports || []).find((y) => y.nom === nom); return r ? r.euros : null; };
      const arr = (det.arrivee && det.arrivee.length >= 2 ? det.arrivee : arrivee).slice(0, 5);
      const rapports = { g: rap('Gagnant'), p: [rap('Placé ' + arr[0]), rap('Placé ' + arr[1]), rap('Placé ' + arr[2])] };
      if (!rapports.g && x.date >= auj) continue; // rapports pas encore publiés
      await db.prepare(`UPDATE quinte_suivi SET statut = 'regle', arrivee = ?, rapports = ?,
        regle = datetime('now') WHERE date = ? AND statut = 'attente'`)
        .bind(JSON.stringify(arr), JSON.stringify(rapports), x.date).run();
    } catch (e) { /* prochain passage */ }
  }
}

function bilanSelection(rows, choix) {
  const b = { courses: 0, chevaux: 0, top3: 0, top5: 0, mise: 0, retour: 0 };
  for (const x of rows) {
    const m = JSON.parse(x.marqueurs || '{}'), arr = JSON.parse(x.arrivee || '[]');
    const sel = uniq(nums(choix(m)));
    if (!sel.length) continue;
    b.courses++;
    const rp = JSON.parse(x.rapports || 'null');
    for (const n of sel) {
      b.chevaux++;
      if (arr.slice(0, 3).includes(n)) b.top3++;
      if (arr.slice(0, 5).includes(n)) b.top5++;
      if (rp && rp.g > 0 && rp.p && rp.p[0] > 0) {
        b.mise += 2;
        if (arr[0] === n) b.retour += rp.g;
        const pos = arr.slice(0, 3).indexOf(n);
        if (pos >= 0 && rp.p[pos] > 0) b.retour += rp.p[pos];
      }
    }
  }
  b.top3Pct = b.chevaux ? Math.round(b.top3 / b.chevaux * 1000) / 10 : null;
  b.rendement = b.mise ? Math.round(b.retour / b.mise * 1000) / 1000 : null;
  delete b.mise; delete b.retour;
  return b;
}

// Bilan privé du suivi gelé Quinté, pour le banc d'essai seulement.
export async function bilanSuiviQuinte(db, auj) {
  await initQuinte(db);
  try { await reglerSuivi(db, auj); } catch (e) { /* prochain passage */ }
  const rows = ((await db.prepare('SELECT * FROM quinte_suivi ORDER BY date').all()).results) || [];
  const reglees = rows.filter((x) => x.statut === 'regle');
  const groupe = (titre, note, lignes) => ({
    titre, note,
    lignes: lignes.map(([libelle, choix]) => ({ libelle, ...bilanSelection(reglees, choix) })),
  });
  return {
    debut: QUINTE_DEBUT, seuils: QUINTE_SEUILS,
    figees: rows.filter((x) => x.statut !== 'annule').length,
    reglees: reglees.length,
    enAttente: rows.filter((x) => x.statut === 'attente').length,
    annulees: rows.filter((x) => x.statut === 'annule').length,
    marqueurs: [
      groupe('Quinté · bases et signal', 'Définitions gelées le 25/12/2026, figées avant le départ.', [
        ['Plus cité unique', (m) => m.plusCiteUnique ? [m.plusCiteUnique] : []],
        ['Fréquence ≥ 7', (m) => m.frequence7],
        ['Signal (unique ou non)', (m) => m.signal],
        ['Signal unique', (m) => m.signal && m.signal.length === 1 ? m.signal : []],
        ['Esseule fort', (m) => m.esseuleFort],
        ['Esseule faible', (m) => m.esseuleFaible],
        ['Cités 1 fois', (m) => m.citations && m.citations.une],
        ['Doublons', (m) => m.citations && m.citations.doublons],
        ['3 fois ou plus', (m) => (m.citations && m.citations.plus || []).map((x) => x.n)],
      ]),
      groupe('Quinté · croisements', 'Communs d’abord, reste croissant ; Rang+4 = compter 5 depuis le commun.', [
        ['Rang+4 LA-LB', (m) => m.ab && m.ab.rang4],
        ['Rang+4 LC-LD', (m) => m.cd && m.cd.rang4],
        ['Rang+5 si un seul commun', (m) => [...((m.ab && m.ab.rang5) || []), ...((m.cd && m.cd.rang5) || [])]],
        ['Dernier LC-LD', (m) => m.dernierCD ? [m.dernierCD] : []],
        ['Mini LA-LB', (m) => m.miniAB],
        ['Mini LA-LB avec le 2e Rang+4', (m) => m.miniAB3],
        ['Mini LC-LD avec le dernier', (m) => m.miniCD],
        ['Mini LC-LD sans le dernier', (m) => m.miniCDsans],
        ['Réunion des deux minis', (m) => m.reunionMinis],
        ['Réunion des deux minis (avec 2e Rang+4)', (m) => m.reunionMinis3],
      ]),
      groupe('Quinté · driver', 'Historique du site, courses d’avant le jour. Inconnu = hors bilan.', [
        ['Rang+4 déjà gagnant avec le cheval', (m) => m.driver && m.driver.rang4DejaGagnant],
        ['Cité outsider (cote > 10) déjà gagnant', (m) => m.driver && m.driver.outsiderCiteDejaGagnant],
        ['Signal unique avec changement de driver', (m) => m.driver && m.driver.signalUniqueChangement ? m.signal : []],
        ['Entraîneur-driver au trot', (m) => m.driver && m.driver.entraineurDriverTrot],
      ]),
      groupe('Quinté · alerte', 'Le n°1 TCR hors des 4 premières cases de C : candidat fragilité.', [
        ['TCR1 dans C 1-4', (m) => m.tcr1DansC14 === true && m.tcr1 ? [m.tcr1] : []],
        ['TCR1 absent de C 1-4', (m) => m.tcr1DansC14 === false && m.tcr1 ? [m.tcr1] : []],
      ]),
    ],
  };
}
