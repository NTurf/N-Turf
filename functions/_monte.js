// Racing Life — le métier de jockey / driver (20/12/2026, Bruno)
// Sur les vraies courses françaises du jour ou du lendemain, le joueur postule pour la monte d'un cheval.
//  · plusieurs joueurs peuvent choisir le même cheval : personne ne reste sur le carreau (26/12/2026, Bruno) ;
//  · choix en aveugle, comme un concours : on ne voit pas les choix des autres avant d'avoir joué
//    dans la course, et une fois validé, c'est gelé — pas de changement, pas de retour en arrière ;
//  · une monte par course et par joueur, 4 montes par jour au plus, jusqu'à 1 minute avant le départ ;
//  · 💛 Cœur des joueurs : si au moins 3 joueurs ont choisi le même cheval, un seul cœur par course,
//    figé 30 minutes avant le départ, affiché sur les pronostics (distinct du ❤ de Bruno) ;
//  · payé selon la place du cheval, comme un vrai : au trot 5 % de l'allocation gagnée par le cheval (répartition
//    76 % propriétaire, 15 % entraîneur, 5 % driver), au galop 8,5 % (jockey). L'argent va dans la trésorerie de l'écurie.
import { cache, get, BASE, detailReunion, groupesArrivee, rangDe, memeHippo } from './_pmu.js';
import { jourParis } from './_acces.js';
import { famille } from './_chevaux.js';
import { fil, mouv, cmouv, mots, RECIT_MOTS, RECIT_PRIME, RECIT_MAX } from './_ecurie.js';
import { ficheVerrouillee, synchroniserFiche, effacerFiche, validerFiche, refuserFiche, retrouverFiche } from './_fiche_unique.js';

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

// 26/12/2026 (Bruno) : métier driver/jockey — entraînement, diète, repos quotidiens, jauge de forme.
// Forme au top (≥ 80 % sur 7 jours) : +10 % sur les gains de monte. Négligée (< 40 %) : −10 %, jamais brutal.
// Aucune pénalité avant l'alerte de première connexion ; grâce de 14 jours ensuite (pas de malus).
export const FORME = { taches: ['entrainement', 'diete', 'repos'], fenetre: 7, top: 0.8, neglige: 0.4, bonus: 0.10, malus: -0.10, graceJours: 14 };
const jourPlus = (iso, n) => { const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const diffJ = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000);
export async function formeDe(db, uid, jourCourse) {
  await prepMonte(db);
  const neutre = (raison) => ({ score: null, coef: 0, label: 'Neutre', raison, fait: [], alerte: false });
  const meta = await db.prepare("SELECT valeur FROM ec_meta WHERE cle = 'forme_lancement'").first();
  const lancement = (meta && meta.valeur) || jourParis(0);
  if (jourCourse < lancement) return neutre('avant le lancement de la forme');
  const j = await db.prepare('SELECT forme_vu FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  const auj = jourParis(0);
  const fait = ((await db.prepare('SELECT tache FROM ec_forme_monte WHERE uid = ? AND jour = ?').bind(uid, auj).all()).results || []).map((x) => x.tache);
  if (!j || !j.forme_vu) return { ...neutre('pas encore averti'), fait, alerte: true };
  if (jourCourse < j.forme_vu) return { ...neutre('avant l\'alerte'), fait };
  let debut = jourPlus(jourCourse, -(FORME.fenetre - 1));
  if (debut < j.forme_vu) debut = j.forme_vu;
  if (debut < lancement) debut = lancement;
  const jours = Math.max(1, diffJ(debut, jourCourse) + 1);
  const n = ((await db.prepare('SELECT COUNT(*) n FROM ec_forme_monte WHERE uid = ? AND jour >= ? AND jour <= ?').bind(uid, debut, jourCourse).first()) || {}).n || 0;
  const score = n / (jours * FORME.taches.length);
  let coef = score >= FORME.top ? FORME.bonus : score < FORME.neglige ? FORME.malus : 0;
  let label = coef > 0 ? 'Au top' : coef < 0 ? 'Négligée' : 'Correcte';
  let raison = `forme ${Math.round(score * 100)} % sur ${jours} jour${jours > 1 ? 's' : ''}`;
  if (coef < 0 && diffJ(j.forme_vu, jourCourse) < FORME.graceJours) { coef = 0; label = 'Correcte'; raison = 'période de grâce après l\'alerte : pas de malus'; }
  return { score, coef, label, raison, fait, alerte: false, grace: diffJ(j.forme_vu, auj) < FORME.graceJours };
}
export async function faireForme(db, uid, d) {
  await prepMonte(db);
  if (!(await db.prepare('SELECT 1 FROM ec_joueurs WHERE uid = ?').bind(uid).first())) return { erreur: 'Créez d\'abord votre écurie.' };
  const auj = jourParis(0);
  if (d.action === 'forme-alerte') {
    await db.prepare('UPDATE ec_joueurs SET forme_vu = ? WHERE uid = ? AND forme_vu IS NULL').bind(auj, uid).run();
    return { ok: true, forme: await formeDe(db, uid, auj) };
  }
  // 30/12/2026 (Bruno) : rappel quotidien Racing Life vu aujourd'hui — il ne réapparaît plus
  // de la journée pour ce joueur, quel que soit l'appareil, même si tout n'est pas terminé.
  if (d.action === 'rappel-tm-vu') {
    await db.prepare('UPDATE ec_joueurs SET rappel_tm_jour = ? WHERE uid = ?').bind(auj, uid).run();
    return { ok: true };
  }
  const t = String(d.tache || '');
  if (!FORME.taches.includes(t)) return { erreur: 'Tâche inconnue.' };
  await db.prepare('UPDATE ec_joueurs SET forme_vu = ? WHERE uid = ? AND forme_vu IS NULL').bind(auj, uid).run();
  await db.prepare("INSERT OR IGNORE INTO ec_forme_monte (uid, jour, tache, heure) VALUES (?, ?, ?, datetime('now'))").bind(uid, auj, t).run();
  return { ok: true, forme: await formeDe(db, uid, auj) };
}

let pret = false;
export async function prepMonte(db) {
  if (pret) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS ec_montes (id INTEGER PRIMARY KEY AUTOINCREMENT, cle TEXT NOT NULL, cle_uid TEXT UNIQUE NOT NULL,
      uid INTEGER NOT NULL, jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL, num INTEGER NOT NULL, cheval TEXT, hippo TEXT,
      heure INTEGER, fam TEXT, statut TEXT NOT NULL DEFAULT 'attente', place INTEGER, alloc INTEGER, gain INTEGER, cree TEXT, maj TEXT)`).run();
  try { await db.prepare('ALTER TABLE ec_montes ADD COLUMN fixe INTEGER').run(); } catch (e) { /* déjà là */ }
  // 25/12/2026 (Bruno) : discipline exacte de la course (PLAT, ATTELE, MONTE…) pour la Cravache, le Sulky et l'Étrier d'or
  try { await db.prepare('ALTER TABLE ec_montes ADD COLUMN disc TEXT').run(); } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE ec_montes ADD COLUMN forme REAL').run(); } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE ec_joueurs ADD COLUMN forme_vu TEXT').run(); } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE ec_joueurs ADD COLUMN rappel_tm_jour TEXT').run(); } catch (e) { /* déjà là */ }
  // 26/12/2026 (Bruno) : plusieurs joueurs sur le même cheval — l'ancienne table rendait « cle »
  // (jour|réunion|course|cheval) unique ; on la reconstruit sans cette unicité, données conservées.
  // « cle_uid » reste unique : un seul choix par joueur et par course (anti-double).
  const sch = await db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ec_montes'").first();
  if (sch && /cle TEXT UNIQUE/i.test(sch.sql || '')) {
    await db.batch([
      db.prepare(`CREATE TABLE ec_montes_new (id INTEGER PRIMARY KEY AUTOINCREMENT, cle TEXT NOT NULL, cle_uid TEXT UNIQUE NOT NULL,
        uid INTEGER NOT NULL, jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL, num INTEGER NOT NULL, cheval TEXT, hippo TEXT,
        heure INTEGER, fam TEXT, statut TEXT NOT NULL DEFAULT 'attente', place INTEGER, alloc INTEGER, gain INTEGER, cree TEXT, maj TEXT, fixe INTEGER, disc TEXT)`),
      db.prepare(`INSERT INTO ec_montes_new (id, cle, cle_uid, uid, jour, reunion, course, num, cheval, hippo, heure, fam, statut, place, alloc, gain, cree, maj, fixe, disc)
        SELECT id, cle, cle_uid, uid, jour, reunion, course, num, cheval, hippo, heure, fam, statut, place, alloc, gain, cree, maj, fixe, disc FROM ec_montes`),
      db.prepare('DROP TABLE ec_montes'),
      db.prepare('ALTER TABLE ec_montes_new RENAME TO ec_montes'),
    ]);
  }
  await db.prepare('CREATE TABLE IF NOT EXISTS ec_meta (cle TEXT PRIMARY KEY, valeur TEXT)').run();
  // 02/01/2027 (Bruno, exceptionnel) : Jmarc a validé par lag une monte pour
  // demain 03/01 à Pornichet. Remise à zéro de cette seule monte, une seule
  // fois (marqueur ec_meta), pour qu'il puisse rechoisir ; aucune autre monte
  // touchée, et un nouveau choix de Jmarc ne sera jamais effacé par ceci.
  try {
    const marqueur = 'correction-monte-jmarc-pornichet-2027-01-03';
    if (!(await db.prepare('SELECT 1 FROM ec_meta WHERE cle = ?').bind(marqueur).first())) {
      const cible = await db.prepare(`SELECT m.id, m.reunion, m.course, m.num, m.cheval FROM ec_montes m
        JOIN users u ON u.id = m.uid
        WHERE lower(u.pseudo) = 'jmarc' AND m.jour = '2027-01-03'
          AND lower(COALESCE(m.hippo, '')) LIKE '%pornichet%' AND m.statut = 'attente'
        ORDER BY m.cree ASC, m.id ASC LIMIT 1`).first();
      if (cible) {
        await db.batch([
          db.prepare('DELETE FROM ec_montes WHERE id = ? AND statut = ?').bind(cible.id, 'attente'),
          db.prepare('INSERT OR IGNORE INTO ec_meta (cle, valeur) VALUES (?, ?)').bind(marqueur,
            JSON.stringify({ id: cible.id, reunion: cible.reunion, course: cible.course, num: cible.num, cheval: cible.cheval })),
        ]);
      }
    }
  } catch (e) { /* correction ponctuelle : ne jamais bloquer les montes */ }
  await db.batch([
    db.prepare('CREATE INDEX IF NOT EXISTS ec_montes_jour ON ec_montes (jour, reunion)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_montes_uid ON ec_montes (uid, jour)'),
    // 💛 Cœur des joueurs figé (un seul par course, cle = jour|réunion|course) ; num NULL = pas de cœur
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_forme_monte (uid INTEGER NOT NULL, jour TEXT NOT NULL, tache TEXT NOT NULL, heure TEXT, PRIMARY KEY (uid, jour, tache))`),
    db.prepare("INSERT OR IGNORE INTO ec_meta (cle, valeur) VALUES ('forme_lancement', ?)").bind(jourParis(0)),
    // 26/12/2026 (Bruno) : compte rendu du driver/jockey virtuel après sa monte réglée,
    // comme celui du propriétaire : 5 mots minimum, validation Bruno, 400 fers, fiche cheval.
    // Un seul par joueur et par monte (monte UNIQUE = anti-double joueur/cheval/course).
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_recits_monte (id INTEGER PRIMARY KEY AUTOINCREMENT, monte INTEGER NOT NULL UNIQUE,
      uid INTEGER NOT NULL, jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL, num INTEGER,
      cheval TEXT NOT NULL, fam TEXT, hippo TEXT, place INTEGER, disc TEXT, texte TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'attente', paye INTEGER NOT NULL DEFAULT 0, cree TEXT NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_coeur_joueurs (cle TEXT PRIMARY KEY, jour TEXT NOT NULL, reunion INTEGER NOT NULL,
      course INTEGER NOT NULL, num INTEGER, cheval TEXT, hippo TEXT, heure INTEGER, joueurs INTEGER NOT NULL DEFAULT 0,
      place INTEGER, statut TEXT NOT NULL DEFAULT 'fige', cree TEXT)`),
  ]);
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
  // choix en aveugle et gelé (26/12/2026, Bruno) : une fois validé, pas de retour en arrière
  if (deja) return deja.num === n ? { ok: true } : { erreur: 'Choix déjà validé dans cette course : une fois validé, c\'est gelé.' };
  const nb = ((await db.prepare("SELECT COUNT(*) n FROM ec_montes WHERE uid = ? AND jour = ? AND statut != 'annule'").bind(uid, iso).first()) || {}).n || 0;
  if (nb >= MAX_JOUR) return { erreur: `Vous avez déjà ${MAX_JOUR} montes ce jour-là : c'est le maximum.` };
  // le fixe est celui du niveau du joueur au moment où il obtient la monte (comme un tarif convenu)
  const niv = await niveauDe(db, uid);
  try {
    await db.prepare(`INSERT INTO ec_montes (cle, cle_uid, uid, jour, reunion, course, num, cheval, hippo, heure, fam, fixe, disc, cree) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
      .bind(`${iso}|${R}|${C}|${n}`, `${iso}|${R}|${C}|${uid}`, uid, iso, R, C, n, h.nom, P.hippo, c.heure, c.fam, niv.fixe, c.discipline || null).run();
  } catch (e) { return { erreur: 'Choix déjà validé dans cette course : une fois validé, c\'est gelé.' }; }
  // choix en aveugle : aucune annonce du choix avant la course (le fil ne parle qu'après l'arrivée)
  return { ok: true };
}

export async function retirer(db, uid, d) {
  // choix gelé (26/12/2026, Bruno) : une monte validée ne se rend plus
  const x = await db.prepare('SELECT id FROM ec_montes WHERE cle_uid = ? AND uid = ?').bind(`${d.jour}|${parseInt(d.reunion, 10)}|${parseInt(d.course, 10)}|${uid}`, uid).first();
  if (!x) return { ok: true };
  return { erreur: 'Choix déjà validé : une fois validé, c\'est gelé.' };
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
      const pct = Math.round(alloc * (PART[m.fam] || PART.Trot)), fixe = m.fixe == null ? NIVEAUX[NIVEAUX.length - 1].fixe : m.fixe;
      const fm = await formeDe(db, m.uid, x.jour);
      const gain = Math.round((fixe + pct) * (1 + fm.coef));
      const fmTxt = fm.coef ? ` · Forme ${fm.label} : ${fm.coef > 0 ? '+' : ''}${Math.round(fm.coef * 100)} %` : '';
      if (gain > 0) ops.push(...mouv(db, m.uid, x.jour, 'monte', gain, `Monte de ${capN(m.cheval)} (${place ? pl(place) : 'non placé'}, ${m.hippo} C${m.course}) : fixe ${fmt(fixe)} fers${pct ? ' + ' + fmt(pct) + ' fers' : ''}${fmTxt}`, null, 'monte-' + m.id));
      ops.push(db.prepare("UPDATE ec_montes SET statut = 'regle', place = ?, alloc = ?, gain = ?, forme = ?, disc = COALESCE(disc, ?), maj = datetime('now') WHERE id = ? AND statut = 'attente'").bind(place || null, alloc, gain, fm.coef, k.discipline || null, m.id));
      if (place >= 1 && place <= 3 && pct > 0) annonces.push({ m, place, gain });
    }
    // 💛 place du Cœur des joueurs de cette course, si un cœur a été figé
    try {
      const cj = await db.prepare('SELECT num FROM ec_coeur_joueurs WHERE cle = ? AND num IS NOT NULL').bind(`${x.jour}|${x.reunion}|${x.course}`).first();
      if (cj) {
        if (np.has(cj.num)) ops.push(db.prepare("UPDATE ec_coeur_joueurs SET statut = 'annule' WHERE cle = ?").bind(`${x.jour}|${x.reunion}|${x.course}`));
        else ops.push(db.prepare("UPDATE ec_coeur_joueurs SET place = ?, statut = 'regle' WHERE cle = ?").bind(rangDe(G, cj.num) || null, `${x.jour}|${x.reunion}|${x.course}`));
      }
    } catch (e) { /* table pas encore créée : le cœur se figera au prochain passage */ }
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
  const mes = (await db.prepare('SELECT reunion, course, num, cheval, hippo, heure, fam, statut, place, gain, fixe, forme FROM ec_montes WHERE uid = ? AND jour = ? ORDER BY heure').bind(uid, iso).all()).results || [];
  // choix en aveugle avant le départ : les choix des autres ne se voient que dans les courses
  // où j'ai déjà joué. Une fois le départ passé, plus d'enjeu (28/12/2026, Bruno) : les montes
  // de tous les joueurs deviennent visibles par tout le monde, même sans avoir joué dans la course.
  const mesCourses = new Set(mes.filter((x) => x.reunion === (R || 0)).map((x) => x.course));
  const maintenant = Date.now();
  const prises = ((await db.prepare('SELECT m.course, m.num, m.cheval, m.heure, m.statut, m.place, m.gain, m.uid, j.nom FROM ec_montes m LEFT JOIN ec_joueurs j ON j.uid = m.uid WHERE m.jour = ? AND m.reunion = ?').bind(iso, R || 0).all()).results || [])
    .filter((x) => x.uid === uid || mesCourses.has(x.course) || x.statut === 'regle' || x.statut === 'annule' || (x.heure && x.heure <= maintenant));
  const cl = (await db.prepare(`SELECT m.uid, j.nom, j.casaque, COUNT(*) montes, SUM(CASE WHEN m.place = 1 THEN 1 ELSE 0 END) victoires,
      SUM(CASE WHEN m.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) places, COALESCE(SUM(m.gain), 0) gains
    FROM ec_montes m LEFT JOIN ec_joueurs j ON j.uid = m.uid WHERE m.statut = 'regle' AND m.jour >= ? AND m.jour <= ? GROUP BY m.uid
    ORDER BY gains DESC, victoires DESC, places DESC LIMIT 100`).bind(mois + '-01', mois + '-31').all()).results || [];
  const NV = await stats30(db, cl.map((x) => x.uid).concat([uid]));
  try {
    const recentes = ((await db.prepare("SELECT jour, reunion, course, num, cheval, fam FROM ec_montes WHERE uid = ? AND statut = 'regle' ORDER BY jour DESC, heure DESC LIMIT 20").bind(uid).all()).results || []);
    for (const m of recentes) await retrouverFiche(db, uid, { jour: m.jour, reunion: m.reunion, course: m.course, nom: m.cheval, fam: m.fam, num: m.num });
  } catch (e) { /* la page reste lisible */ }
  const aRaconter = ((await db.prepare(`SELECT m.id monte, m.jour, m.reunion, m.course, m.num, m.cheval, m.hippo, m.fam, m.place,
      r.texte, r.statut, r.paye FROM ec_montes m LEFT JOIN ec_recits_monte r ON r.monte = m.id
      WHERE m.uid = ? AND m.statut = 'regle' ORDER BY m.jour DESC, m.heure DESC LIMIT 20`).bind(uid).all()).results || []);
  return {
    recitsMonte: aRaconter, recitMots: RECIT_MOTS, recitPrime: RECIT_PRIME, recitSurplus: RECIT_MONTE_SURPLUS, recitPrimeMonte: RECIT_PRIME + RECIT_MONTE_SURPLUS,
    forme: await formeDe(db, uid, jourParis(0)),
    mois, max: MAX_JOUR, niveau: NV.get(uid), niveaux: NIVEAUX.map((x) => ({ nom: x.nom, ico: x.ico, fixe: x.fixe, vic: x.vic })), minMontes: MIN_MONTES,
    mes: mes.map((x) => ({ ...x, parti: !!(x.heure && Date.now() > x.heure - FERME_MS) })),
    prises: prises.map((x) => ({ course: x.course, num: x.num, cheval: x.cheval, statut: x.statut, place: x.place, gain: x.gain, nom: x.nom || 'Une écurie', moi: x.uid === uid })),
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
  const lock = await db.prepare('INSERT OR IGNORE INTO ec_meta (cle, valeur) VALUES (?, ?)').bind(`or-${periode}-${clePeriode}`, 'en-cours').run();
  if (!lock.meta || !lock.meta.changes) return;
  try {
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
  await db.prepare('UPDATE ec_meta SET valeur = ? WHERE cle = ?').bind(auj, `or-${periode}-${clePeriode}`).run();
  for (const v of vainqueurs) {
    const texte = periode === 'mois'
      ? `🏆 ${v.x.nom || 'Une écurie'} remporte le ${v.nom} du mois ${clePeriode.split('-').reverse().join('/')} : +${fmt(v.prime)} fers`
      : `🏆 ${v.x.nom || 'Une écurie'} remporte le ${v.nom} ${clePeriode} : +${fmt(v.prime)} fers`;
    await fil(db, 'monte', texte, { cle: `orf-${periode}-${clePeriode}-${v.cle}` });
  }
  } catch (e) { await db.prepare("DELETE FROM ec_meta WHERE cle = ? AND valeur = 'en-cours'").bind(`or-${periode}-${clePeriode}`).run(); throw e; }
}

// 💛 Cœur des joueurs (26/12/2026, Bruno) : calculé sur les choix gelés des montes.
// Un seul cœur par course, si au moins 3 joueurs ont choisi le même cheval (le plus choisi ;
// à égalité, celui choisi en premier). Figé 30 minutes avant le départ, au premier passage
// suivant (page des montes ou pronostics) ; ensuite il ne bouge plus, même si d'autres jouent.
export async function figerCoeursJoueurs(db) {
  await prepMonte(db);
  const seuil = Date.now() + 30 * 60000;
  const courses = (await db.prepare(`SELECT DISTINCT m.jour, m.reunion, m.course, m.hippo, m.heure FROM ec_montes m
    WHERE m.statut != 'annule' AND m.heure IS NOT NULL AND m.heure <= ?
      AND NOT EXISTS (SELECT 1 FROM ec_coeur_joueurs k WHERE k.cle = m.jour || '|' || m.reunion || '|' || m.course)
    ORDER BY m.heure LIMIT 60`).bind(seuil).all()).results || [];
  for (const c of courses) {
    const top = await db.prepare(`SELECT num, cheval, COUNT(DISTINCT uid) joueurs, MAX(place) place FROM ec_montes
      WHERE jour = ? AND reunion = ? AND course = ? AND statut != 'annule'
      GROUP BY num ORDER BY joueurs DESC, MIN(cree) ASC, num ASC LIMIT 1`).bind(c.jour, c.reunion, c.course).first();
    const coeur = top && top.joueurs >= 3 ? top : null;
    await db.prepare(`INSERT OR IGNORE INTO ec_coeur_joueurs (cle, jour, reunion, course, num, cheval, hippo, heure, joueurs, place, statut, cree)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
      .bind(`${c.jour}|${c.reunion}|${c.course}`, c.jour, c.reunion, c.course,
        coeur ? coeur.num : null, coeur ? coeur.cheval : null, c.hippo, c.heure,
        coeur ? coeur.joueurs : 0, coeur && coeur.place ? coeur.place : null,
        coeur && coeur.place ? 'regle' : 'fige').run();
  }
}
export async function bilanCoeurJoueurs(db) {
  await prepMonte(db);
  const q = async (cond, binds) => { const b = await db.prepare(`SELECT COUNT(*) coeurs,
      SUM(CASE WHEN place IS NOT NULL THEN 1 ELSE 0 END) courus,
      SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) gagnants,
      SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) dansLes3
    FROM ec_coeur_joueurs WHERE num IS NOT NULL AND statut != 'annule' ${cond}`).bind(...binds).first();
    return { coeurs: (b && b.coeurs) || 0, courus: (b && b.courus) || 0, gagnants: (b && b.gagnants) || 0, dansLes3: (b && b.dansLes3) || 0 }; };
  const aujC = jourParis(), precC = new Date(Date.UTC(+aujC.slice(0,4), +aujC.slice(5,7)-2, 1)).toISOString().slice(0,7);
  const tout = await q('', []);
  return { ...tout, periodes: {
    mois: await q('AND substr(jour,1,7) = ?', [aujC.slice(0,7)]),
    moisPrecedent: await q('AND substr(jour,1,7) = ?', [precC]),
    annee: await q('AND substr(jour,1,4) = ?', [aujC.slice(0,4)]),
    anneePrecedente: await q('AND substr(jour,1,4) = ?', [String(+aujC.slice(0,4)-1)]),
  } };
}
export async function coeurJoueurCourse(db, jour, R, C) {
  await figerCoeursJoueurs(db);
  const k = await db.prepare('SELECT num, joueurs FROM ec_coeur_joueurs WHERE cle = ? AND num IS NOT NULL').bind(`${jour}|${R}|${C}`).first();
  return k ? { num: k.num, joueurs: k.joueurs } : null;
}
// Attache le 💛 aux courses du course par course publié (même hippodrome, même numéro de course)
export async function attacherCoeurJoueurs(db, cpc) {
  if (!cpc || !Array.isArray(cpc.reunions)) return cpc;
  await figerCoeursJoueurs(db);
  const iso = /^\d{2}\/\d{2}\/\d{4}$/.test(cpc.date || '') ? cpc.date.split('/').reverse().join('-') : cpc.date;
  const rows = (await db.prepare('SELECT course, num, joueurs, hippo FROM ec_coeur_joueurs WHERE jour = ? AND num IS NOT NULL').bind(iso).all()).results || [];
  for (const re of cpc.reunions) for (const c of re.courses || []) {
    const num = parseInt(String(c.course).replace(/\D/g, ''), 10);
    const k = rows.find((x) => x.course === num && memeHippo(re.brut || re.hippodrome, x.hippo));
    c.coeurJoueurs = k ? [k.num] : [];
    c.coeurJoueursNb = k ? k.joueurs : 0;
  }
  cpc.bilanCoeurJoueurs = await bilanCoeurJoueurs(db);
  return cpc;
}

export const RECIT_MONTE_SURPLUS = 100; // Bruno : 400 fers comme le propriétaire + 100 de surplus
// ===== Compte rendu de monte (26/12/2026, Bruno) =====
// Après une monte réglée, le driver/jockey virtuel raconte comment s'est comporté son cheval.
// Même règle que le propriétaire : 5 mots minimum, validation par Bruno dans l'Administration,
// 400 fers après validation, affiché sur la fiche du cheval (section distincte, seuls les validés).
export async function ecrireRecitMonte(db, uid, d) {
  await prepMonte(db);
  const m = await db.prepare("SELECT * FROM ec_montes WHERE id = ? AND uid = ? AND statut = 'regle'").bind(parseInt(d.monte, 10) || 0, uid).first();
  if (!m) return { erreur: 'Monte introuvable ou pas encore réglée.' };
  let texte = String(d.texte || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, RECIT_MAX);
  if (texte && mots(texte) < RECIT_MOTS) return { erreur: `Votre compte rendu doit faire au moins ${RECIT_MOTS} mots (il en fait ${mots(texte)}).` };
  const entreeFiche = { jour: m.jour, reunion: m.reunion, course: m.course, nom: m.cheval, fam: m.fam, num: m.num };
  if (await ficheVerrouillee(db, uid, entreeFiche)) return { erreur: 'Cette fiche unique a déjà été validée : elle ne peut plus être modifiée.' };
  if (!texte) { await effacerFiche(db, uid, entreeFiche); return { ok: true, efface: true }; }
  await db.prepare(`INSERT INTO ec_recits_monte (monte, uid, jour, reunion, course, num, cheval, fam, hippo, place, disc, texte, cree)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(monte) DO UPDATE SET texte = excluded.texte, cree = excluded.cree, statut = 'attente'`)
    .bind(m.id, uid, m.jour, m.reunion, m.course, m.num, m.cheval, m.fam, m.hippo, m.place, m.disc, texte, jourParis(0)).run();
  const e = await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(uid).first();
  const role = m.fam === 'Galop' ? 'jockey' : 'driver';
  try {
    await db.prepare("INSERT INTO ec_fil (quand, type, texte, detail, cheval, fam, cle) VALUES (datetime('now'), 'recit', ?, ?, ?, ?, ?) ON CONFLICT(cle) DO UPDATE SET detail = excluded.detail")
      .bind(`✍️ ${(e && e.nom) || 'Une écurie'} (${role} virtuel) raconte la course de ${capN(m.cheval)}${m.hippo ? ' à ' + capN(m.hippo) : ''} le ${m.jour.split('-').reverse().slice(0, 2).join('/')}`,
        texte, m.cheval, m.fam, `rcm-${m.id}`).run();
  } catch (err) {}
  const fiche = await synchroniserFiche(db, uid, entreeFiche, texte, 'attente');
  return { ok: true, fiche: fiche ? { contextes: fiche.contextes, primeTotale: fiche.primeTotale } : null };
}
export async function recitsMonteAValider(db) {
  await prepMonte(db);
  return ((await db.prepare(`SELECT r.id, r.jour, r.reunion, r.course, r.texte, r.cheval, r.fam, r.hippo, r.place, j.nom ecurie
    FROM ec_recits_monte r JOIN ec_joueurs j ON j.uid = r.uid WHERE r.statut = 'attente' ORDER BY r.id LIMIT 60`).all()).results || [])
    .map((x) => ({ ...x, payable: true, role: x.fam === 'Galop' ? 'jockey' : 'driver' }));
}
export async function validerRecitMonte(db, id, ok) {
  await prepMonte(db);
  const r = await db.prepare('SELECT * FROM ec_recits_monte WHERE id = ?').bind(id).first();
  if (!r) return { erreur: 'Compte rendu introuvable.' };
  const entreeFiche = { jour: r.jour, reunion: r.reunion, course: r.course, nom: r.cheval, fam: r.fam, num: r.num };
  if (!ok) { await refuserFiche(db, r.uid, entreeFiche, r.texte); return { ok: true }; }
  const fiche = await validerFiche(db, r.uid, entreeFiche, r.texte);
  const paye = !!(fiche && fiche.payes.some((x) => x.cle === 'monte'));
  return { ok: true, paye, fiche: fiche ? { contextes: fiche.contextes, payes: fiche.payes, total: fiche.total } : null };
}
// Publics, fiche du cheval : uniquement les validés, rétroactif, les plus récents d'abord.
export async function recitsMonteCheval(db, nom, fam) {
  await prepMonte(db);
  const r = await db.prepare(`SELECT r.id, r.jour, r.reunion, r.course, r.texte, r.hippo, r.place, r.fam, j.nom ecurie, j.casaque, u.pseudo
    FROM ec_recits_monte r JOIN ec_joueurs j ON j.uid = r.uid LEFT JOIN users u ON u.id = r.uid
    WHERE UPPER(r.cheval) = ? AND r.fam = ? AND j.bloque = 0 AND r.statut = 'valide'
    ORDER BY r.jour DESC, r.id DESC LIMIT 30`).bind(String(nom || '').toUpperCase(), fam === 'Galop' ? 'Galop' : 'Trot').all();
  return (r.results || []).map((x) => ({ ...x, role: x.fam === 'Galop' ? 'jockey' : 'driver',
    casaque: x.casaque ? JSON.parse(x.casaque) : null }));
}
