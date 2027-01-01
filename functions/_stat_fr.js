// Synthèse N-TURF de secours pour les courses françaises (05/12/2026, demande d'un membre, accord de Bruno ;
// 30/12/2026 au soir, Bruno : quatre chevaux seulement ne suffisent pas, il en faut de quatre à huit selon
// le nombre de partants) : calculée comme la synthèse étrangère
// (cote, forme, réussite du cheval, du jockey/driver et de l'entraîneur ; au galop aussi le poids et la corde).
// Il ne remplace jamais la synthèse publiée par Bruno (course par course ou Quinté+) : il s'affiche seulement quand il n'y en a pas.
// Il est figé au départ et a son propre bilan (1 € gagnant + 1 € placé sur le 1er), jamais mélangé avec celui de Bruno.
import { cache, get, BASE, detailCourse } from './_pmu.js';
import { classer } from './_annuaire_int.js';
import { prepAnnuaire, slug } from './_annuaire.js';

const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const J = (s, d) => { try { return JSON.parse(s); } catch (e) { return d; } };
export const NB = 8;
// Nombre de chevaux de la synthèse de secours selon les partants (30/12/2026, Bruno) :
// 4 jusqu'à 7 partants, 5 de 8 à 10, 6 de 11 à 13, 7 de 14 à 16, 8 au-delà.
export const nbSecours = (partants) => partants <= 7 ? 4 : partants <= 10 ? 5 : partants <= 13 ? 6 : partants <= 16 ? 7 : 8;
export const famille = (d) => (/ATTELE|MONTE|trot/i.test(d || '') ? 'Trot' : 'Galop');

let _pret = false;
export async function prepStatFr(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fr_stat (jour TEXT NOT NULL, r INTEGER NOT NULL, c INTEGER NOT NULL, hippo TEXT, disc TEXT, heure INTEGER,
      sel TEXT NOT NULL, cotes INTEGER NOT NULL DEFAULT 0, maj INTEGER, arr TEXT, rg REAL, rp REAL, etat TEXT NOT NULL DEFAULT 'attente', essais INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (jour, r, c))`),
    db.prepare('CREATE INDEX IF NOT EXISTS fr_stat_etat ON fr_stat (etat, heure)'),
  ]);
  // pays de la réunion (06/12/2026) : les réunions étrangères du PMU hors de nos pays (Argentine…) ont aussi leur pronostic,
  // mais leur bilan reste à part de celui des courses françaises
  try { await db.prepare('ALTER TABLE fr_stat ADD COLUMN pays TEXT').run(); } catch (e) { /* déjà là */ }
  _pret = true;
}

// Calcul du pronostic d'une course (course brute du programme PMU), gardé et figé au départ
export async function statFr(db, jour, reu, c) {
  await prepStatFr(db); await prepAnnuaire(db);
  const R = reu.numOfficiel, C = c.numOrdre, now = Date.now(), heure = c.heureDepart || null;
  const old = await db.prepare('SELECT sel, cotes, maj FROM fr_stat WHERE jour = ? AND r = ? AND c = ?').bind(jour, R, C).first();
  const parti = heure && heure < now;
  if (parti && old) return { sel: J(old.sel, []), cotes: !!old.cotes, figee: true, partants: J(old.sel, []).length };
  if (parti && !old) return null; // pas de pronostic fait avant le départ : on n'en invente pas après
  const d = pmuDate(jour);
  const parts = await cache(db, `part-${d}-R${R}C${C}`, 300, () => get(`${BASE}/${d}/R${R}/C${C}/participants`));
  const P = ((parts && parts.participants) || []).filter((p) => p.statut !== 'NON_PARTANT');
  if (P.length < 2) return null;
  const nb = Math.min(nbSecours(P.length), P.length);
  // Une ancienne sélection de quatre chevaux ne suffit plus sur un gros champ : on la recalcule.
  if (old && J(old.sel, []).length >= nb && now - (old.maj || 0) < 5 * 60000) return { sel: J(old.sel, []).slice(0, nb), cotes: !!old.cotes, figee: false, partants: P.length };
  // réussite des jockeys/drivers et entraîneurs : leurs fiches de l'annuaire (places officielles enregistrées par le site)
  const ids = [...new Set(P.flatMap((p) => [String(p.driver || p.jockey || '').trim() && slug('jockey', String(p.driver || p.jockey).trim()), String(p.entraineur || '').trim() && slug('entraineur', String(p.entraineur).trim())]).filter(Boolean))];
  const PR = {};
  for (let i = 0; i < ids.length; i += 80) {
    const lot = ids.slice(i, i + 80);
    for (const x of (await db.prepare(`SELECT id, partants, victoires, places FROM an_pros WHERE id IN (${lot.map(() => '?').join(',')})`).bind(...lot).all()).results || []) PR[x.id] = { c: x.partants, v: x.victoires, p: x.places };
  }
  const cotes = {};
  const L = P.map((p) => {
    const co = (p.dernierRapportDirect && +p.dernierRapportDirect.rapport) || (p.dernierRapportReference && +p.dernierRapportReference.rapport);
    if (co > 0) cotes[p.numPmu] = co;
    const nc = +p.nombreCourses || 0, dr = String(p.driver || p.jockey || '').trim(), en = String(p.entraineur || '').trim();
    return { num: p.numPmu, musique: String(p.musique || ''),
      st: { ch: nc ? { c: nc, v: +p.nombreVictoires || 0, p: +p.nombrePlaces || 0 } : null, dr: dr ? PR[slug('jockey', dr)] || null : null, en: en ? PR[slug('entraineur', en)] || null : null,
        pd: +p.handicapPoids || +p.poidsConditionMonte || null, cd: +p.placeCorde || null } };
  });
  const k = classer(L, cotes, famille(c.discipline) === 'Galop');
  const sel = k.ordre.slice(0, nb);
  const hippo = (reu.hippodrome && (reu.hippodrome.libelleCourt || reu.hippodrome.libelleLong)) || '';
  const pays = (reu.pays && reu.pays.code) || 'FRA';
  await db.prepare(`INSERT INTO fr_stat (jour, r, c, hippo, disc, heure, sel, cotes, maj, pays) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(jour, r, c) DO UPDATE SET sel = excluded.sel, cotes = excluded.cotes, maj = excluded.maj, heure = excluded.heure, pays = excluded.pays`)
    .bind(jour, R, C, hippo, famille(c.discipline), heure, JSON.stringify(sel), k.avecCote ? 1 : 0, now, pays).run();
  return { sel, cotes: k.avecCote, figee: false, partants: P.length };
}

// Pronostics préparés d'avance : les courses françaises qui partent dans les 90 minutes (toutes, même si personne ne les ouvre)
export async function preparerStatFr(db, max = 2) {
  await prepStatFr(db);
  const jour = jourParis(0), now = Date.now();
  const prog = await cache(db, 'prog-' + pmuDate(jour), 120, () => get(`${BASE}/${pmuDate(jour)}`));
  const A = [];
  for (const reu of (prog && prog.programme && prog.programme.reunions) || []) {
    if (!(reu.pays && reu.pays.code === 'FRA')) continue;
    for (const c of reu.courses || []) if (c.heureDepart && c.heureDepart > now && c.heureDepart - now < 90 * 60000) A.push([reu, c]);
  }
  A.sort((a, b) => a[1].heureDepart - b[1].heureDepart);
  let n = 0;
  for (const [reu, c] of A) {
    if (n >= max) break;
    const x = await db.prepare('SELECT maj FROM fr_stat WHERE jour = ? AND r = ? AND c = ?').bind(jour, reu.numOfficiel, c.numOrdre).first();
    if (x && now - (x.maj || 0) < 10 * 60000) continue;
    try { await statFr(db, jour, reu, c); } catch (e) { /* PMU indisponible */ }
    n++;
  }
}

// Après l'arrivée : arrivée et rapports du 1er du pronostic (1 € gagnant, 1 € placé)
export async function avancerStatFr(db, max = 2) {
  await prepStatFr(db);
  const now = Date.now();
  const A = (await db.prepare("SELECT jour, r, c, sel, essais FROM fr_stat WHERE etat = 'attente' AND heure IS NOT NULL AND heure < ? ORDER BY heure LIMIT ?").bind(now - 20 * 60000, max).all()).results || [];
  for (const x of A) {
    let etat = 'attente', arr = null, rg = null, rp = null;
    try {
      const d = pmuDate(x.jour);
      const prog = await cache(db, 'prog-' + d, x.jour < jourParis(0) ? 86400 : 120, () => get(`${BASE}/${d}`));
      const reu = ((prog && prog.programme && prog.programme.reunions) || []).find((r) => r.numOfficiel === x.r);
      const c = reu && (reu.courses || []).find((k) => k.numOrdre === x.c);
      if (!c) etat = 'annulee';
      else {
        const det = await detailCourse(db, d, x.r, c);
        const s = J(x.sel, []), n1 = s[0];
        if (det.arrivee.length && det.definitive && n1) {
          arr = det.arrivee.slice(0, 5);
          const ex = (det.exaequo || []).find((e) => e.rang === 1), gagnants = ex ? ex.chevaux : [det.arrivee[0]];
          const G = det.rapports.filter((r) => r.nom === 'Gagnant' && (!r.comb || r.comb.includes(n1)));
          const Pl = det.rapports.filter((r) => /^Plac/.test(r.nom) && (r.comb ? r.comb.includes(n1) : new RegExp('\\b' + n1 + '$').test(r.nom)));
          const np = det.partants.some((p) => p.n === n1 && p.np);
          rg = np ? 1 : gagnants.includes(n1) ? (G.length ? G[0].euros : null) : 0;
          rp = np ? 1 : det.arrivee.slice(0, 3).includes(n1) ? (Pl.length ? Pl[0].euros : null) : 0;
          // un rapport manquant pour un cheval à l'arrivée : jamais compté perdant, on attend (règle n° 3)
          etat = rg === null || rp === null ? 'attente' : 'fini';
        }
      }
    } catch (e) { etat = 'attente'; }
    if (etat === 'attente' && x.essais >= 8 && x.jour < jourParis(0)) etat = 'sansrapport';
    await db.prepare('UPDATE fr_stat SET etat = ?, arr = COALESCE(?, arr), rg = ?, rp = ?, essais = essais + 1 WHERE jour = ? AND r = ? AND c = ?')
      .bind(etat, arr ? JSON.stringify(arr) : null, rg, rp, x.jour, x.r, x.c).run();
  }
}

// Bilan (en nombres et en euros) : depuis le début, 30 et 7 derniers jours, par discipline
export async function bilanStatFr(db, disc) {
  await prepStatFr(db);
  const T = (await db.prepare("SELECT jour, r, c, hippo, disc, sel, arr, rg, rp FROM fr_stat WHERE etat = 'fini' AND (pays IS NULL OR pays = 'FRA') ORDER BY jour").all()).results || [];
  const discs = ['Trot', 'Galop'].filter((k) => T.some((x) => x.disc === k));
  const L = disc ? T.filter((x) => x.disc === disc) : T;
  const tot = (rows) => {
    const t = { courses: rows.length, g1: 0, p1: 0, gIn4: 0, couple: 0, tierce: 0, miseG: 0, retourG: 0, miseP: 0, retourP: 0 };
    for (const x of rows) {
      const s = J(x.sel, []), a = J(x.arr, []);
      if (x.rg > 0) t.g1++; if (x.rp > 0) t.p1++;
      if (a[0] && s.includes(a[0])) t.gIn4++;
      if (a.length >= 2 && a.slice(0, 2).every((n) => s.includes(n))) t.couple++;
      if (a.length >= 3 && a.slice(0, 3).every((n) => s.includes(n))) t.tierce++;
      t.miseG += 1; t.retourG += x.rg || 0; t.miseP += 1; t.retourP += x.rp || 0;
    }
    const r2 = (v) => Math.round(v * 100) / 100;
    t.retourG = r2(t.retourG); t.retourP = r2(t.retourP); t.netG = r2(t.retourG - t.miseG); t.netP = r2(t.retourP - t.miseP);
    return t;
  };
  const aujS = jourParis(), lim = (k) => { const d = new Date(Date.now() - k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }); const borne = [d, aujS.slice(0,8)+'01', aujS.slice(0,4)+'-01-01'].sort().pop(); return L.filter((x) => x.jour >= borne && x.jour.slice(0,7) === aujS.slice(0,7)); };
  const an = jourParis().slice(0, 4), prec = String(+an - 1);
  return { disc: disc || null, discs, nb: NB, annee: an, anneePrecedente: prec,
    mois: tot(L.filter((x) => x.jour.slice(0, 7) === aujS.slice(0,7))), moisPrecedent: tot(L.filter((x) => x.jour.slice(0, 7) === new Date(Date.UTC(+an, +aujS.slice(5,7)-2, 1)).toISOString().slice(0,7))),
    bilanAnnee: tot(L.filter((x) => x.jour.slice(0, 4) === an)),
    bilanAnneePrecedente: tot(L.filter((x) => x.jour.slice(0, 4) === prec)),
    tout: tot(L), j30: tot(lim(29)), j7: tot(lim(6)), debut: L.length ? L[0].jour : null };
}
