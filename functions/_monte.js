// Turf Manager — le métier de jockey / driver (20/12/2026, Bruno)
// Sur les vraies courses françaises du jour ou du lendemain, le joueur postule pour la monte d'un cheval.
//  · un cheval = un seul jockey ou driver du jeu : le premier qui postule obtient la monte ;
//  · une monte par course, 4 montes par jour au plus ;
//  · jusqu'à 1 minute avant le départ ; retirable tant que la course n'est pas partie ;
//  · payé selon la place du cheval, comme un vrai : au trot 5 % de l'allocation gagnée par le cheval (répartition
//    76 % propriétaire, 15 % entraîneur, 5 % driver), au galop 8,5 % (jockey). L'argent va dans la trésorerie de l'écurie.
import { cache, get, BASE, detailReunion, groupesArrivee, rangDe } from './_pmu.js';
import { jourParis } from './_acces.js';
import { famille } from './_chevaux.js';
import { fil, mouv, cmouv } from './_ecurie.js';

export const MAX_JOUR = 4, FERME_MS = 60000, PART = { Trot: 0.05, Galop: 0.085 };
// 20/12/2026 (Bruno : « je payais le driver 200 € par course et il touchait un pourcentage ») : un fixe par monte courue,
// selon le niveau du joueur sur ses 30 derniers jours de montes dans le jeu, en plus du pourcentage
export const NIVEAUX = [
  { id: 'crack', nom: 'Crack', ico: '🏆', fixe: 400, vic: 8 },
  { id: 'premier', nom: 'Premier plan', ico: '⭐', fixe: 300, vic: 4 },
  { id: 'confirme', nom: 'Confirmé', ico: '🏇', fixe: 200, vic: 1 },
  { id: 'apprenti', nom: 'Apprenti', ico: '🐣', fixe: 100, vic: 0 },
];
export const MIN_MONTES = 10;
export function niveauStats(montes, vic) {
  const n = montes >= MIN_MONTES ? NIVEAUX.find((x) => vic >= x.vic) : NIVEAUX[NIVEAUX.length - 1];
  const i = NIVEAUX.indexOf(n), sup = i > 0 ? NIVEAUX[i - 1] : null;
  const manque = !sup ? null : montes < MIN_MONTES ? { montes: MIN_MONTES - montes, vic: Math.max(0, sup.vic - vic) } : { montes: 0, vic: sup.vic - vic };
  return { ...n, montes, victoires: vic, suivant: sup ? { nom: sup.nom, ico: sup.ico, fixe: sup.fixe, manque } : null };
}
async function stats30(db, uids) {
  const M = new Map(); if (!uids.length) return M;
  const L = [...new Set(uids)];
  const r = (await db.prepare(`SELECT uid, COUNT(*) n, SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) v FROM ec_montes WHERE statut = 'regle' AND jour >= ? AND uid IN (${L.map(() => '?').join(',')}) GROUP BY uid`)
    .bind(jourParis(-30), ...L).all()).results || [];
  for (const x of r) M.set(x.uid, niveauStats(x.n || 0, x.v || 0));
  for (const u of L) if (!M.has(u)) M.set(u, niveauStats(0, 0));
  return M;
}
export async function niveauDe(db, uid) { return (await stats30(db, [uid])).get(uid); }
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const capN = (s) => String(s || '').toLowerCase().replace(/(^|[\s'-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Du|De|Des|La|Le|Les|D')\b(?=\s|[A-ZÀ-Ý])/g, (m) => m.toLowerCase());
const fmt = (n) => Math.round(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
const pl = (p) => (p === 1 ? '1er' : p + 'e');

let pret = false;
export async function prepMonte(db) {
  if (pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_montes (id INTEGER PRIMARY KEY AUTOINCREMENT, cle TEXT UNIQUE NOT NULL, cle_uid TEXT UNIQUE NOT NULL,
      uid INTEGER NOT NULL, jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL, num INTEGER NOT NULL, cheval TEXT, hippo TEXT,
      heure INTEGER, fam TEXT, statut TEXT NOT NULL DEFAULT 'attente', place INTEGER, alloc INTEGER, gain INTEGER, cree TEXT, maj TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_montes_jour ON ec_montes (jour, reunion)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_montes_uid ON ec_montes (uid, jour)'),
  ]);
  try { await db.prepare('ALTER TABLE ec_montes ADD COLUMN fixe INTEGER').run(); } catch (e) { /* déjà là */ }
  // 25/12/2026 (Bruno) : discipline exacte de la course (PLAT, ATTELE, MONTE…) pour la Cravache, le Sulky et l'Étrier d'or
  try { await db.prepare('ALTER TABLE ec_montes ADD COLUMN disc TEXT').run(); } catch (e) { /* déjà là */ }
  pret = true;
}

const prog = (db, iso) => cache(db, 'prog-' + pmuDate(iso), 120, () => get(`${BASE}/${pmuDate(iso)}`));
const reunionsFR = (p) => ((p && p.programme && p.programme.reunions) || []).filter((r) => r.pays && r.pays.code === 'FRA');
const nomHippo = (r) => capN((r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || ('R' + r.numOfficiel));

// Allocation gagnée par le cheval à sa place (même règle que les gains des propriétaires du jeu)
export function allocPlace(k, p, fam) {
  if (p >= 1 && p <= 5) return +k['montantOffert' + (p === 1 ? '1er' : p + 'eme')] || 0;
  if (fam === 'Trot' && (p === 6 || p === 7)) return Math.round((+k.montantTotalOffert || +k.montantPrix || 0) * (p === 6 ? 0.02 : 0.01));
  if (fam === 'Galop' && (p === 6 || p === 7)) {
    const tot = +k.montantTotalOffert || 0, cinq = ['1er', '2eme', '3eme', '4eme', '5eme'].reduce((s, x) => s + (+k['montantOffert' + x] || 0), 0);
    const reste = tot - cinq; return reste > tot * 0.005 ? Math.round(reste / 2) : 0;
  }
  return 0;
}

// Le programme d'un jour : réunions françaises (pour les boutons) et, pour la réunion choisie, ses courses et partants
export async function programme(db, iso, R) {
  const p = await prog(db, iso), now = Date.now();
  const L = reunionsFR(p).sort((a, b) => a.numOfficiel - b.numOfficiel);
  const reunions = L.map((r) => ({ r: r.numOfficiel, hippo: nomHippo(r), nb: (r.courses || []).length,
    fini: (r.courses || []).every((c) => (c.heureDepart || 0) < now - FERME_MS) }));
  const reu = L.find((r) => r.numOfficiel === R) || L.find((r) => !(r.courses || []).every((c) => (c.heureDepart || 0) < now - FERME_MS)) || L[0];
  if (!reu) return { reunions, reunion: null, courses: [] };
  const D = await detailReunion(db, pmuDate(iso), reu);
  return { reunions, reunion: reu.numOfficiel, hippo: nomHippo(reu), courses: D.map((c) => ({
    c: c.num, heure: c.heure, libelle: c.libelle, discipline: c.discipline, fam: famille(c.discipline), allocation: c.allocation,
    ouvert: !!(c.heure && now < c.heure - FERME_MS) && !(c.arrivee || []).length, arrivee: (c.arrivee || []).slice(0, 5),
    partants: (c.partants || []).map((x) => ({ n: x.n, nom: x.nom, np: x.np, monte: x.monte })),
  })) };
}

export async function postuler(db, uid, d) {
  const iso = String(d.jour || '');
  if (![jourParis(0), jourParis(1)].includes(iso)) return { erreur: 'On ne postule que pour les courses d\'aujourd\'hui ou de demain.' };
  if (!(await db.prepare('SELECT 1 FROM ec_joueurs WHERE uid = ?').bind(uid).first())) return { erreur: 'Créez d\'abord votre écurie pour devenir jockey ou driver.' };
  const R = parseInt(d.reunion, 10), C = parseInt(d.course, 10), n = parseInt(d.cheval, 10);
  const P = await programme(db, iso, R);
  if (P.reunion !== R) return { erreur: 'Réunion introuvable.' };
  const c = P.courses.find((x) => x.c === C);
  if (!c) return { erreur: 'Course introuvable.' };
  if (!c.ouvert) return { erreur: 'Cette course est fermée : on postule jusqu\'à 1 minute avant le départ.' };
  const h = c.partants.find((x) => x.n === n);
  if (!h || h.np) return { erreur: 'Choisissez un cheval partant (pas un non-partant).' };
  const deja = await db.prepare("SELECT id, num FROM ec_montes WHERE cle_uid = ?").bind(`${iso}|${R}|${C}|${uid}`).first();
  if (!deja) {
    const nb = ((await db.prepare("SELECT COUNT(*) n FROM ec_montes WHERE uid = ? AND jour = ? AND statut != 'annule'").bind(uid, iso).first()) || {}).n || 0;
    if (nb >= MAX_JOUR) return { erreur: `Vous avez déjà ${MAX_JOUR} montes ce jour-là : c'est le maximum.` };
  }
  const pris = await db.prepare('SELECT m.uid, j.nom FROM ec_montes m LEFT JOIN ec_joueurs j ON j.uid = m.uid WHERE m.cle = ?').bind(`${iso}|${R}|${C}|${n}`).first();
  if (pris && pris.uid !== uid) return { erreur: `Trop tard : ${pris.nom || 'une autre écurie'} a déjà la monte de ce cheval.` };
  if (pris) return { ok: true };
  // changer de cheval dans la même course : l'ancienne monte est libérée
  if (deja) await db.prepare("DELETE FROM ec_montes WHERE id = ? AND statut = 'attente'").bind(deja.id).run();
  // le fixe est celui du niveau du joueur au moment où il obtient la monte (comme un tarif convenu)
  const niv = await niveauDe(db, uid);
  try {
    await db.prepare(`INSERT INTO ec_montes (cle, cle_uid, uid, jour, reunion, course, num, cheval, hippo, heure, fam, fixe, disc, cree) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
      .bind(`${iso}|${R}|${C}|${n}`, `${iso}|${R}|${C}|${uid}`, uid, iso, R, C, n, h.nom, P.hippo, c.heure, c.fam, niv.fixe, c.discipline || null).run();
  } catch (e) { return { erreur: 'Trop tard : une autre écurie vient de prendre la monte de ce cheval.' }; }
  // 20/12/2026 (Bruno) : chaque monte annoncée dès qu'elle est prise, avec l'heure de départ (fil des écuries + bandeau)
  try {
    if (deja) await db.prepare('DELETE FROM ec_fil WHERE cle = ?').bind(`mpris-${iso}-${R}-${C}-${deja.num}`).run();
    const e = await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(uid).first();
    const hh = c.heure ? new Date(c.heure).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).replace(':', ' h ') : '';
    const quand = iso === jourParis(0) ? '' : 'demain, ';
    await fil(db, 'monte', `🏇 ${(e && e.nom) || 'Une écurie'} prend la monte de ${capN(h.nom)} (${P.hippo} C${C}, ${quand}départ ${hh})`, { cheval: h.nom, fam: c.fam, cle: `mpris-${iso}-${R}-${C}-${n}` });
  } catch (e) { /* l'annonce n'empêche pas la monte */ }
  return { ok: true };
}

export async function retirer(db, uid, d) {
  const x = await db.prepare('SELECT id, heure, statut, num FROM ec_montes WHERE cle_uid = ? AND uid = ?').bind(`${d.jour}|${parseInt(d.reunion, 10)}|${parseInt(d.course, 10)}|${uid}`, uid).first();
  if (!x) return { ok: true };
  if (x.statut !== 'attente' || (x.heure && Date.now() > x.heure - FERME_MS)) return { erreur: 'La course est partie : la monte ne peut plus être rendue.' };
  await db.prepare("DELETE FROM ec_montes WHERE id = ? AND statut = 'attente'").bind(x.id).run();
  try { await db.prepare('DELETE FROM ec_fil WHERE cle = ?').bind(`mpris-${d.jour}-${parseInt(d.reunion, 10)}-${parseInt(d.course, 10)}-${x.num}`).run(); } catch (e) { /* */ }
  return { ok: true };
}

// Paie les montes des courses courues (une demi-heure après le départ, ou jour passé). Au plus quelques courses par appel.
let _dernier = 0;
export async function regler(db, force = false) {
  if (!force && Date.now() - _dernier < 60000) return;
  _dernier = Date.now();
  await prepMonte(db);
  const now = Date.now(), auj = jourParis(0);
  const L = (await db.prepare("SELECT DISTINCT jour, reunion, course FROM ec_montes WHERE statut = 'attente' AND heure < ? ORDER BY jour, heure LIMIT 12").bind(now - 30 * 60000).all()).results || [];
  const progs = {};
  for (const x of L) {
    if (!progs[x.jour]) { try { progs[x.jour] = await prog(db, x.jour); } catch (e) { continue; } }
    const reu = ((progs[x.jour] && progs[x.jour].programme && progs[x.jour].programme.reunions) || []).find((r) => r.numOfficiel === x.reunion);
    const k = reu && (reu.courses || []).find((z) => z.numOrdre === x.course);
    const G = k ? groupesArrivee(k) : [];
    const rows = (await db.prepare("SELECT * FROM ec_montes WHERE jour = ? AND reunion = ? AND course = ? AND statut = 'attente'").bind(x.jour, x.reunion, x.course).all()).results || [];
    if (!G.length) {
      // course annulée ou jamais courue la veille : monte annulée
      if (x.jour < auj) await db.batch(rows.map((m) => db.prepare("UPDATE ec_montes SET statut = 'annule', maj = datetime('now') WHERE id = ? AND statut = 'attente'").bind(m.id)));
      continue;
    }
    // non-partants (déclarés le jour même) : monte annulée
    let np = new Set();
    try { const parts = await cache(db, `part-${pmuDate(x.jour)}-R${x.reunion}C${x.course}`, 1800, () => get(`${BASE}/${pmuDate(x.jour)}/R${x.reunion}/C${x.course}/participants`));
      np = new Set(((parts && parts.participants) || []).filter((p) => p.statut === 'NON_PARTANT').map((p) => p.numPmu)); } catch (e) { /* */ }
    const ops = [], annonces = [];
    for (const m of rows) {
      if (np.has(m.num)) { ops.push(db.prepare("UPDATE ec_montes SET statut = 'annule', maj = datetime('now') WHERE id = ? AND statut = 'attente'").bind(m.id)); continue; }
      const place = rangDe(G, m.num), alloc = place ? allocPlace(k, place, m.fam) : 0;
      const pct = Math.round(alloc * (PART[m.fam] || PART.Trot)), fixe = m.fixe == null ? NIVEAUX[NIVEAUX.length - 1].fixe : m.fixe, gain = fixe + pct;
      if (gain > 0) ops.push(...mouv(db, m.uid, x.jour, 'monte', gain, `Monte de ${capN(m.cheval)} (${place ? pl(place) : 'non placé'}, ${m.hippo} C${m.course}) : fixe ${fmt(fixe)} fers${pct ? ' + ' + fmt(pct) + ' fers' : ''}`, null, 'monte-' + m.id));
      ops.push(db.prepare("UPDATE ec_montes SET statut = 'regle', place = ?, alloc = ?, gain = ?, disc = COALESCE(disc, ?), maj = datetime('now') WHERE id = ? AND statut = 'attente'").bind(place || null, alloc, gain, k.discipline || null, m.id));
      if (place >= 1 && place <= 3 && pct > 0) annonces.push({ m, place, gain });
    }
    if (ops.length) await db.batch(ops);
    for (const a of annonces) {
      const e = await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(a.m.uid).first();
      const qui = (e && e.nom) || 'Une écurie', verbe = a.m.fam === 'Galop' ? 'monte' : 'drive';
      await fil(db, 'monte', `🏇 ${qui} ${verbe} ${capN(a.m.cheval)} : ${pl(a.place)} à ${a.m.hippo} (+${fmt(a.gain)} fers)`, { cheval: a.m.cheval, fam: a.m.fam, cle: 'mt-' + a.m.id });
    }
  }
}

// Ce qu'affiche la page : mes montes du jour, les montes prises dans la réunion, le classement du mois
export async function etat(db, uid, iso, R) {
  const mois = iso.slice(0, 7);
  const mes = (await db.prepare('SELECT reunion, course, num, cheval, hippo, heure, fam, statut, place, gain, fixe FROM ec_montes WHERE uid = ? AND jour = ? ORDER BY heure').bind(uid, iso).all()).results || [];
  const prises = (await db.prepare('SELECT m.course, m.num, m.uid, j.nom FROM ec_montes m LEFT JOIN ec_joueurs j ON j.uid = m.uid WHERE m.jour = ? AND m.reunion = ?').bind(iso, R || 0).all()).results || [];
  const cl = (await db.prepare(`SELECT m.uid, j.nom, j.casaque, COUNT(*) montes, SUM(CASE WHEN m.place = 1 THEN 1 ELSE 0 END) victoires,
      SUM(CASE WHEN m.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) places, COALESCE(SUM(m.gain), 0) gains
    FROM ec_montes m LEFT JOIN ec_joueurs j ON j.uid = m.uid WHERE m.statut = 'regle' AND m.jour >= ? AND m.jour <= ? GROUP BY m.uid
    ORDER BY gains DESC, victoires DESC, places DESC LIMIT 100`).bind(mois + '-01', mois + '-31').all()).results || [];
  const NV = await stats30(db, cl.map((x) => x.uid).concat([uid]));
  return {
    mois, max: MAX_JOUR, niveau: NV.get(uid), niveaux: NIVEAUX.map((x) => ({ nom: x.nom, ico: x.ico, fixe: x.fixe, vic: x.vic })), minMontes: MIN_MONTES,
    mes: mes.map((x) => ({ ...x, parti: !!(x.heure && Date.now() > x.heure - FERME_MS) })),
    prises: prises.map((x) => ({ course: x.course, num: x.num, nom: x.nom || 'Une écurie', moi: x.uid === uid })),
    classement: cl.map((x) => { let c = null; try { c = x.casaque ? JSON.parse(x.casaque) : null; } catch (e) {} const nv = NV.get(x.uid); return { nom: x.nom || 'Écurie', casaque: c, niveau: nv ? nv.ico + ' ' + nv.nom : '', montes: x.montes, victoires: x.victoires, places: x.places, gains: x.gains, moi: x.uid === uid }; }),
  };
}

// 25/12/2026 (Bruno) : les trois classements de montes, comme en vrai —
// Cravache d'or (plat), Sulky d'or (attelé), Étrier d'or (monté), sur l'année et sur le mois.
// Classés aux victoires, puis places, puis fers gagnés, puis moins de montes.
// Primes (25/12/2026, Bruno) : chaque mois 5 000 / 3 000 / 1 500 fers par discipline,
// et dix fois plus pour l'année complète : 50 000 / 30 000 / 15 000 fers.
export const PRIMES_OR_MOIS = [5000, 3000, 1500];
export const PRIMES_OR_ANNEE = [50000, 30000, 15000];
const DISC_OR = [['cravache', 'PLAT', "Cravache d'or"], ['sulky', 'ATTELE', "Sulky d'or"], ['etrier', 'MONTE', "Étrier d'or"]];

async function classementsOrPeriode(db, debut, fin) {
  await prepMonte(db);
  // montes réglées avant l'ajout de la discipline : on la retrouve dans le programme officiel du jour
  const jours = (await db.prepare("SELECT DISTINCT jour FROM ec_montes WHERE statut = 'regle' AND (disc IS NULL OR disc = '') AND jour >= ? AND jour <= ? ORDER BY jour LIMIT 40").bind(debut, fin).all()).results || [];
  for (const { jour } of jours) {
    let p; try { p = await prog(db, jour); } catch (e) { continue; }
    const ops = [];
    for (const r of ((p && p.programme && p.programme.reunions) || [])) for (const k of (r.courses || []))
      if (k.discipline) ops.push(db.prepare("UPDATE ec_montes SET disc = ? WHERE jour = ? AND reunion = ? AND course = ? AND (disc IS NULL OR disc = '')").bind(k.discipline, jour, r.numOfficiel, k.numOrdre));
    if (ops.length) { try { await db.batch(ops); } catch (e) { /* on réessaiera au prochain affichage */ } }
  }
  const q = async (disc) => (await db.prepare(`SELECT m.uid, j.nom, j.casaque, COUNT(*) montes,
      SUM(CASE WHEN m.place = 1 THEN 1 ELSE 0 END) victoires, SUM(CASE WHEN m.place BETWEEN 2 AND 3 THEN 1 ELSE 0 END) places,
      COALESCE(SUM(m.gain), 0) gains
    FROM ec_montes m LEFT JOIN ec_joueurs j ON j.uid = m.uid
    WHERE m.statut = 'regle' AND m.disc = ? AND m.jour >= ? AND m.jour <= ? GROUP BY m.uid
    ORDER BY victoires DESC, places DESC, gains DESC, montes ASC LIMIT 100`).bind(disc, debut, fin).all()).results || [];
  const inconnues = ((await db.prepare("SELECT COUNT(*) n FROM ec_montes WHERE statut = 'regle' AND (disc IS NULL OR disc = '') AND jour >= ? AND jour <= ?").bind(debut, fin).first()) || {}).n || 0;
  const out = { inconnues };
  for (const [cle, disc] of DISC_OR) out[cle] = await q(disc);
  return out;
}
export async function classementsOr(db, annee) {
  return { annee, ...(await classementsOrPeriode(db, annee + '-01-01', annee + '-12-31')) };
}
export async function classementsOrMois(db, mois) {
  return { mois, ...(await classementsOrPeriode(db, mois + '-01', mois + '-31')) };
}

// Versement des primes du mois et de l'année écoulés (une seule fois, au premier passage suivant,
// comme les podiums de concours). Pas de rétroactivité avant le lancement : premier mois payé
// décembre 2026 (début janvier 2027), première année payée 2026. Sans victoire ni place, pas de prime.
export async function payerPrimesOr(db) {
  const auj = jourParis(0);
  const moisPrec = (() => { const t = new Date(auj.slice(0, 7) + '-01T12:00:00Z'); t.setUTCDate(0); return t.toISOString().slice(0, 7); })();
  // mois écoulés non encore payés, de décembre 2026 au mois dernier
  for (let m = '2026-12'; m <= moisPrec;) {
    await payerPeriodeOr(db, 'mois', m, auj);
    const t = new Date(m + '-15T12:00:00Z'); t.setUTCMonth(t.getUTCMonth() + 1); m = t.toISOString().slice(0, 7);
  }
  for (let a = 2026; a < +auj.slice(0, 4); a++) await payerPeriodeOr(db, 'annee', String(a), auj);
}
async function payerPeriodeOr(db, periode, clePeriode, auj) {
  const fait = await db.prepare('SELECT valeur FROM ec_meta WHERE cle = ?').bind(`or-${periode}-${clePeriode}`).first();
  if (fait) return;
  const lock = await db.prepare('INSERT OR IGNORE INTO ec_meta (cle, valeur) VALUES (?, ?)').bind(`or-${periode}-${clePeriode}`, auj).run();
  if (!lock.meta || !lock.meta.changes) return;
  const C = periode === 'mois' ? await classementsOrMois(db, clePeriode) : await classementsOr(db, clePeriode);
  const primes = periode === 'mois' ? PRIMES_OR_MOIS : PRIMES_OR_ANNEE;
  const ops = [], vainqueurs = [];
  for (const [cle, , nom] of DISC_OR) {
    const laureats = (C[cle] || []).filter((x) => (x.victoires || 0) + (x.places || 0) > 0).slice(0, 3);
    for (let i = 0; i < laureats.length; i++) {
      const x = laureats[i];
      if (!(await db.prepare('SELECT 1 FROM ec_joueurs WHERE uid = ?').bind(x.uid).first())) continue;
      const libelle = periode === 'mois'
        ? `🏆 ${nom} du mois ${clePeriode.split('-').reverse().join('/')} : ${pl(i + 1)}`
        : `🏆 ${nom} ${clePeriode} : ${pl(i + 1)} de l'année`;
      ops.push(...cmouv(db, x.uid, auj, 'podium', primes[i], libelle, `or-${periode}-${clePeriode}-${cle}-${i + 1}`));
      if (i === 0) vainqueurs.push({ cle, nom, x, prime: primes[0] });
    }
  }
  if (ops.length) await db.batch(ops);
  for (const v of vainqueurs) {
    const texte = periode === 'mois'
      ? `🏆 ${v.x.nom || 'Une écurie'} remporte le ${v.nom} du mois ${clePeriode.split('-').reverse().join('/')} : +${fmt(v.prime)} fers`
      : `🏆 ${v.x.nom || 'Une écurie'} remporte le ${v.nom} ${clePeriode} : +${fmt(v.prime)} fers`;
    await fil(db, 'monte', texte, { cle: `orf-${periode}-${clePeriode}-${v.cle}` });
  }
}
