// Concours Quinté+ N-TURF : règles validées par Bruno le 23/11/2026
// Monnaie : fers à cheval. Gain = rapport PMU pour 1 € × mise d'une combinaison.
import { BASE, cache, get, preparer, groupesArrivee, variantesArrivee } from './_pmu.js';
import { lireContenu, pseudoAffiche } from './_auth.js';
import { limites, classer, chevauxFormule, estTrot } from './_formule.js';
import ETUDES from './_etude_liste.js';
import { cmouv, opsRembourse } from './_ecurie.js';

// Deux formats, l'historique de l'ancien est gardé tel quel :
//  - jusqu'au 27/11/2026 : 7 chevaux + 1 complément (Quinté+ sur les 7 : 21 combinaisons, 42 fers) → 171,50 fers par jour
//  - à partir du 28/11/2026 : 8 chevaux, pas de complément ; Tiercé, Quarté+ et Quinté+ combinés sur les 8 (demande des membres)
//    Tiercé 56 combinaisons à 1 fer (56), Quarté+ 70 à 1,50 (105), Quinté+ 56 à 2 (112) → 370 fers par jour
export const DEBUT_8 = '2026-11-28';
export const formatDu = (iso) => (String(iso) >= DEBUT_8 ? 8 : 7);
export const misesDu = (iso) => formatDu(iso) === 8
  ? { sgp: 40, couple: 12, tierce: 56, quarte: 105, multi: 45, quinte: 112 }
  : { sgp: 40, couple: 12, tierce: 10, quarte: 22.5, multi: 45, quinte: 42 };
export const miseDu = (iso) => formatDu(iso) === 8 ? 370 : 171.5;
export const MISE = misesDu(DEBUT_8);
export const MISE_JOUR = 171.5; // ancien format (gardé pour l'historique)
const r2 = (x) => Math.round(x * 100) / 100;

export const parisJour = () => new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }); // AAAA-MM-JJ
// Jour du concours : celui du Quinté+ d'aujourd'hui tant qu'il n'est pas calculé ;
// dès que ses rapports définitifs sont tombés (ou s'il n'y a pas de Quinté+ aujourd'hui), le concours passe au lendemain
export async function jourConcours(db) {
  const auj = parisJour();
  await rattraper(db, auj);
  // 31/12/2026 (Bruno : pronos du concours disparus, redemandés à chaque fois) :
  // tant que la course du jour n'est pas calculée, ou que des pronos du jour
  // sont déjà validés, on ne bascule JAMAIS au lendemain sur un incident PMU
  // (programme absent ou illisible) : les pronos du jour resteraient en base
  // sous leur date, invisibles, et la page redemanderait de tout refaire.
  try {
    const ligne = await db.prepare('SELECT statut, partants FROM concours_jours WHERE date = ?').bind(auj).first();
    if (ligne && ligne.statut !== 'calcule') {
      // 31/12/2026 (Bruno, prono du matin introuvable) : avant la correction de
      // 6 h 31, un incident PMU tôt le matin faisait basculer le jour du concours
      // au lendemain et le prono validé le matin même était enregistré sous la
      // date du lendemain, invisible le jour de la course. Un prono daté demain
      // mais saisi aujourd'hui, alors que la course du jour n'est pas calculée,
      // ne peut pas être un prono de demain préparé à l'avance (la page ne
      // l'ouvre qu'après le calcul du jour) : on le remet à sa vraie date,
      // seulement si ses 8 chevaux sont partants aujourd'hui et si le membre
      // n'a pas déjà un prono aujourd'hui. Robots du site exclus.
      try {
        const t = new Date(auj + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + 1);
        const dem = t.toISOString().slice(0, 10);
        const parts = new Set(JSON.parse(ligne.partants || '[]').filter((x) => !x.np).map((x) => x.n));
        if (parts.size) {
          const rows = (await db.prepare(`SELECT p.user_id, p.chevaux, p.saisi FROM concours_pronos p JOIN users u ON u.id = p.user_id
            WHERE p.date = ? AND u.role != 'robot' AND date(p.saisi, '+1 hour') = ?`).bind(dem, auj).all()).results || [];
          for (const r of rows) {
            let ch = []; try { ch = JSON.parse(r.chevaux); } catch (e) {}
            if (!Array.isArray(ch) || ch.length !== 8 || !ch.every((n) => parts.has(n))) continue;
            const deja = await db.prepare('SELECT 1 FROM concours_pronos WHERE date = ? AND user_id = ?').bind(auj, r.user_id).first();
            if (deja) continue;
            await db.prepare('UPDATE concours_pronos SET date = ? WHERE date = ? AND user_id = ?').bind(auj, dem, r.user_id).run();
          }
        }
      } catch (e) {}
      return auj;
    }
    if (!ligne) {
      const n = await db.prepare('SELECT COUNT(*) AS n FROM concours_pronos WHERE date = ?').bind(auj).first();
      if (n && n.n > 0) return auj;
    }
  } catch (e) {}
  let j = null, erreur = false;
  try { j = await calculerSiPret(db, auj); } catch (e) { erreur = true; }
  if (erreur) return auj; // incident PMU : on reste sur aujourd'hui, pas de bascule
  if (j && j.statut !== 'calcule') return auj;
  const t = new Date(auj + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}
// Jours passés restés « ouverts » (ex. 02/12/2026, dead-heat : l'arrivée n'avait que 4 chevaux) : on les calcule
let _rattrape = 0;
export async function rattraper(db, auj) {
  if (Date.now() - _rattrape < 10 * 60000) return; // au plus toutes les 10 minutes par instance
  _rattrape = Date.now();
  try {
    const t = new Date(auj + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - 15);
    const L = (await db.prepare("SELECT date FROM concours_jours WHERE statut != 'calcule' AND date < ? AND date >= ? ORDER BY date").bind(auj, t.toISOString().slice(0, 10)).all()).results || [];
    for (const x of L.slice(0, 3)) { try { await calculerSiPret(db, x.date); } catch (e) {} }
  } catch (e) {}
}
// Deux salles, un seul moteur : 'pro' = Coulisses des Coursesnostics (concours_pronos), 'tm' = Turf Manager (concours_pronos_tm)
export const tablePronos = (salle) => (salle === 'tm' ? 'concours_pronos_tm' : 'concours_pronos');
// Turf Manager : pour jouer le concours, il faut posséder un cheval (ou des parts), ou des parts d'une écurie de groupe
export async function joueurTM(db, u) {
  if (!u) return false;
  if (u.role === 'admin' || u.moderateur) return true;
  try {
    const a = await db.prepare("SELECT 1 FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval WHERE p.uid = ? AND c.etat = 'actif' AND p.nb > 0 LIMIT 1").bind(u.id).first();
    if (a) return true;
    const g = await db.prepare('SELECT 1 FROM ec_gparts WHERE uid = ? AND nb > 0 LIMIT 1').bind(u.id).first();
    return !!g;
  } catch (e) { return false; }
}
export const isoVersPmu = (iso) => iso.split('-').reverse().join('');
export const isoVersFr = (iso) => iso.split('-').reverse().join('/');

let _pret_initConcours = false;
export async function initConcours(db) {
  if (_pret_initConcours) return; // une seule fois par instance (évite de relire la base à chaque requête)
  await preparer(db);
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS concours_jours (
      date TEXT PRIMARY KEY, reunion INTEGER, course INTEGER, hippodrome TEXT, libelle TEXT, heure INTEGER,
      partants TEXT, arrivee TEXT, rapports TEXT, statut TEXT NOT NULL DEFAULT 'ouvert', maj TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS concours_pronos (
      date TEXT NOT NULL, user_id INTEGER NOT NULL, chevaux TEXT NOT NULL, saisi TEXT NOT NULL,
      retenu TEXT, gains REAL, detail TEXT, PRIMARY KEY (date, user_id))`),
    // 20/12/2026 (Bruno) : le même concours dans Turf Manager, avec ses propres grilles et son propre classement
    db.prepare(`CREATE TABLE IF NOT EXISTS concours_pronos_tm (
      date TEXT NOT NULL, user_id INTEGER NOT NULL, chevaux TEXT NOT NULL, saisi TEXT NOT NULL,
      retenu TEXT, gains REAL, detail TEXT, PRIMARY KEY (date, user_id))`),
  ]);
  // arrivée place par place (dead-heat) : [[10],[2],[15],[3,14]]
  try { await db.prepare('ALTER TABLE concours_jours ADD COLUMN groupes TEXT').run(); } catch (e) { /* déjà là */ }
  // 21/12/2026 (Bruno) : Turf Manager en fers à cheval — le joueur choisit ses paris (Tiercé, Quarté+, Quinté+, Multi en 4),
  // la mise est retirée de sa trésorerie de concours à la validation, les gains y sont versés au calcul
  for (const col of ['jeux TEXT', 'mise REAL', 'paye INTEGER NOT NULL DEFAULT 0']) { try { await db.prepare('ALTER TABLE concours_pronos_tm ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ } }
  _pret_initConcours = true;
}

// Paris au choix du concours de Turf Manager (sur les 8 chevaux ; Multi en 4 sur les 6 premiers), aux tarifs de base du PMU
export const JEUX_TM = { tierce: 'Tiercé', quarte: 'Quarté+', quinte: 'Quinté+', multi: 'Multi en 4' };
export function miseTM(iso, jeux) { const M = misesDu(iso); return (jeux || []).reduce((t, k) => t + (M[k] || 0), 0); }
export function jeuxValides(L) { const S = [...new Set((Array.isArray(L) ? L : []).filter((k) => JEUX_TM[k]))]; return Object.keys(JEUX_TM).filter((k) => S.includes(k)); }

// ---------- Lecture des rapports PMU ----------
const n = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const val = (r) => (Number(r && r.dividendePourUnEuro) || 0) / 100;
const nums = (c) => String(c || '').split(/[^0-9]+/).filter(Boolean).map(Number);

export function lireRapportsConcours(blocs) {
  const R = { g: {}, p: {}, cg: {}, cp: {}, t: {}, qa: {}, qi: {}, m4: 0, m4c: {} };
  if (!Array.isArray(blocs)) return R;
  const pris = new Map();
  for (const b of blocs) {
    if (!b || !b.typePari) continue;
    const tp = String(b.typePari).replace(/^E_/, ''), cur = pris.get(tp);
    if (!cur || (cur.audience !== 'NATIONAL' && b.audience === 'NATIONAL') || (/^E_/.test(cur.typePari) && !/^E_/.test(b.typePari))) pris.set(tp, b);
  }
  const each = (k, f) => { const b = pris.get(k); if (b && !b.rembourse) (b.rapports || []).forEach((r) => { if (!String(r.combinaison || '').includes('NP')) f(r); }); };
  each('SIMPLE_GAGNANT', (r) => { const c = nums(r.combinaison)[0]; if (c) R.g[c] = val(r); });
  each('SIMPLE_PLACE', (r) => { const c = nums(r.combinaison)[0]; if (c) R.p[c] = val(r); });
  each('COUPLE_GAGNANT', (r) => { const c = nums(r.combinaison); if (c.length === 2) R.cg[c.sort((a, b) => a - b).join('-')] = val(r); });
  each('COUPLE_PLACE', (r) => { const c = nums(r.combinaison); if (c.length === 2) R.cp[c.sort((a, b) => a - b).join('-')] = val(r); });
  const ordreDes = (k, o) => each(k, (r) => {
    // Le PMU écrit « Quinté+ ordre », « Quarté+ désordre », « Bonus 4sur5 », « Bonus 3 », « Bonus »…
    // Dead-heat : un rapport par ordre d'arrivée possible → gardés par combinaison (oc : ordre exact, dc : désordre)
    const l = n(r.libelle), v = val(r), cb = nums(r.combinaison);
    if (l.includes('bonus4sur5')) o.b45 = Math.max(o.b45 || 0, v);
    else if (l.includes('bonus4')) o.b4 = Math.max(o.b4 || 0, v);
    else if (l.includes('bonus3') || l.endsWith('bonus')) o.b3 = Math.max(o.b3 || 0, v);
    else if (l.endsWith('desordre')) { o.d = Math.max(o.d || 0, v); if (cb.length) (o.dc = o.dc || {})[cb.slice().sort((a, b) => a - b).join('-')] = v; }
    else if (l.endsWith('ordre')) { o.o = Math.max(o.o || 0, v); if (cb.length) (o.oc = o.oc || {})[cb.join('-')] = v; }
  });
  ordreDes('TIERCE', R.t); ordreDes('QUARTE_PLUS', R.qa); ordreDes('QUINTE_PLUS', R.qi);
  // le PMU ne publie souvent plus qu'un « Bonus 4sur5 » : il paie aussi les 4 premiers (Bonus 4)
  if (!R.qi.b4 && R.qi.b45) R.qi.b4 = R.qi.b45;
  each('MULTI', (r) => { if (/en4$/.test(n(r.libelle)) || n(r.libelle) === 'multien4') { R.m4 = Math.max(R.m4, val(r)); const cb = nums(r.combinaison); if (cb.length === 4) R.m4c[cb.sort((a, b) => a - b).join('-')] = val(r); } });
  return R;
}

// ---------- Non-partants ----------
// Format 8 : les non-partants sont simplement retirés (pas de complément).
// Format 7 (ancien) : le complément remplace le 1er non-partant.
export function pronoRetenu(ch, np, fmt) {
  const NP = new Set(np || []);
  if (fmt === 8) return ch.slice(0, 8).filter((x) => !NP.has(x));
  const p = ch.slice(0, 7), comp = ch[7];
  const i = p.findIndex((x) => NP.has(x));
  if (i < 0) return p;
  const out = [];
  p.forEach((x, k) => { if (k === i) { if (!NP.has(comp)) out.push(comp); } else if (!NP.has(x)) out.push(x); });
  return out;
}

function combis(a, k) {
  const out = [];
  (function rec(s, acc) { if (acc.length === k) { out.push(acc); return; } for (let i = s; i < a.length; i++) rec(i + 1, acc.concat(a[i])); })(0, []);
  return out;
}
// Ordre : les chevaux arrivés sont dans le même ordre que dans le classement du joueur
const dansLOrdre = (liste, top) => top.every((h, i) => i === 0 || liste.indexOf(top[i - 1]) < liste.indexOf(h));

// ---------- Calcul des gains d'un pronostic ----------
// V : les ordres d'arrivée possibles (dead-heat). Sans dead-heat : [arr].
// Chaque combinaison jouée est payée une seule fois, au meilleur des ordres possibles,
// avec le rapport publié par le PMU pour cette combinaison (ex. 02/12/2026 : Quarté+ ordre 10-2-15-3 = 2 094,90 ; 10-2-15-14 = 1 034,10).
export function calculer(liste, arr, R, fmt, V) {
  const nQ = fmt === 8 ? 8 : 7; // chevaux joués au Quinté+
  if (!Array.isArray(V) || !V.length) V = [arr];
  const L = [], add = (pari, type, fers) => { if (fers > 0) L.push({ pari, type, fers: r2(fers) }); };
  const cleT = (t) => t.slice().sort((a, b) => a - b).join('-');
  // rapport ordre / désordre d'un top donné : celui de sa combinaison s'il est publié, sinon le rapport unique
  const rapO = (o, t) => (o.oc && Object.keys(o.oc).length ? (o.oc[t.join('-')] || 0) : (o.o || 0));
  const rapD = (o, t) => (o.dc && Object.keys(o.dc).length ? (o.dc[cleT(t)] || 0) : (o.d || 0));
  // SGP : chevaux 1 et 2, 4 fers gagnant + 16 fers placé chacun
  liste.slice(0, 2).forEach((h) => {
    if (V.some((v) => v[0] === h) && R.g[h]) add('Simple', 'Gagnant du ' + h, R.g[h] * 4);
    if (R.p[h]) add('Simple', 'Placé du ' + h, R.p[h] * 16);
  });
  // Couplé : chevaux 1 à 3 (3 paires), 2 fers gagnant + 2 fers placé par paire
  combis(liste.slice(0, 3), 2).forEach((c) => {
    const k = c.slice().sort((a, b) => a - b).join('-');
    if (R.cg[k]) add('Couplé', 'Gagnant ' + k, R.cg[k] * 2);
    if (R.cp[k]) add('Couplé', 'Placé ' + k, R.cp[k] * 2);
  });
  const odr = (nom, sel, k, mise, o) => {
    combis(sel, k).forEach((c) => {
      let best = null;
      for (const v of V) {
        const t = v.slice(0, k);
        if (t.length !== k || !t.every((h) => c.includes(h))) continue;
        const ro = dansLOrdre(liste, t) ? rapO(o, t) : 0;
        const x = ro ? { type: 'Ordre', r: ro } : { type: 'Désordre', r: rapD(o, t) };
        if (!best || x.r > best.r) best = x;
      }
      if (best) add(nom, best.type, best.r * mise);
    });
  };
  const dans = (c, t) => t.every((h) => c.includes(h));
  // Tiercé : chevaux 1 à 5 (ancien format) ou les 8, combiné, 1 fer la combinaison
  odr('Tiercé', liste.slice(0, fmt === 8 ? 8 : 5), 3, 1, R.t);
  // Quarté+ : chevaux 1 à 6 (ancien format) ou les 8, combiné, 1,50 fer la combinaison, + bonus 3
  const s6 = liste.slice(0, 6), sQa = liste.slice(0, fmt === 8 ? 8 : 6);
  odr('Quarté+', sQa, 4, 1.5, R.qa);
  if (R.qa.b3 && arr.length >= 4) combis(sQa, 4).forEach((c) => {
    // bonus 3 : les 3 premiers, mais aucun des ordres possibles n'a ses 4 premiers dans la combinaison
    if (V.some((v) => dans(c, v.slice(0, 3))) && !V.some((v) => dans(c, v.slice(0, 4)))) add('Quarté+', 'Bonus 3', R.qa.b3 * 1.5);
  });
  // Multi en 4 : chevaux 1 à 6, 3 fers la combinaison
  if (R.m4 && arr.length >= 4) combis(s6, 4).forEach((c) => {
    let r = 0;
    for (const v of V) { const t = v.slice(0, 4); if (dans(c, t)) r = Math.max(r, Object.keys(R.m4c || {}).length ? (R.m4c[cleT(t)] || 0) : R.m4); }
    if (r) add('Multi en 4', 'Multi en 4', r * 3);
  });
  // Quinté+ : chevaux 1 à 7 (ancien format) ou 1 à 8, combiné, 2 fers la combinaison, + bonus 4, 4 sur 5, 3
  odr('Quinté+', liste.slice(0, nQ), 5, 2, R.qi);
  if (arr.length >= 5) combis(liste.slice(0, nQ), 5).forEach((c) => {
    if (V.some((v) => v.length >= 5 && dans(c, v.slice(0, 5)))) return; // déjà payée au Quinté+
    let best = null;
    for (const v of V) {
      const top = (k) => v.slice(0, k), k5 = top(5).filter((h) => c.includes(h)).length;
      let x = null;
      if (k5 === 4) {
        if (dans(c, top(4))) { if (R.qi.b4) x = { type: 'Bonus 4', r: R.qi.b4 }; }
        else if (R.qi.b45) x = { type: 'Bonus 4 sur 5', r: R.qi.b45 };
      } else if (k5 === 3 && dans(c, top(3)) && R.qi.b3) x = { type: 'Bonus 3', r: R.qi.b3 };
      if (x && (!best || x.r > best.r || (x.r === best.r && x.type === 'Bonus 4'))) best = x;
    }
    if (best) add('Quinté+', best.type, best.r * 2);
  });
  // Regroupe les lignes identiques (ex. plusieurs bonus 3)
  const g = [];
  L.forEach((x) => { const y = g.find((z) => z.pari === x.pari && z.type === x.type); if (y) { y.fers = r2(y.fers + x.fers); y.nb++; } else g.push({ ...x, nb: 1 }); });
  return { gains: r2(g.reduce((s, x) => s + x.fers, 0)), detail: g };
}

// 31/12/2026 (Bruno) : un pronostic déposé pour une autre course, avec un
// numéro absent des partants officiels (ex. 17 ou 18 alors que le Quinté+ du
// 01/01/2027 compte 16 partants), est impossible à calculer. On supprime
// seulement ces pronostics-là, avant le calcul, pour que le membre puisse le
// refaire ; les pronostics valides et les non-partants déclarés sont gardés.
// La suppression est tracée, et la mise Turf Manager est rendue.
export async function nettoyerPronosImpossibles(db, iso, j) {
  if (!j || j.statut === 'calcule') return 0;
  let partants = [];
  try { partants = JSON.parse(j.partants || '[]').map((p) => p.n); } catch (e) { return 0; }
  if (!partants.length) return 0;
  const ok = new Set(partants);
  let supprimes = 0;
  await initCorrections(db);
  for (const T of ['concours_pronos', 'concours_pronos_tm']) {
    let rows = [];
    try { rows = ((await db.prepare(`SELECT * FROM ${T} WHERE date = ?`).bind(iso).all()).results || []); } catch (e) { continue; }
    for (const p of rows) {
      let ch = [];
      try { ch = JSON.parse(p.chevaux || '[]'); } catch (e) { ch = []; }
      const valide = Array.isArray(ch) && ch.length === 8 && new Set(ch).size === 8 && ch.every((n) => ok.has(n));
      if (valide) continue;
      const ops = [];
      if (T === 'concours_pronos_tm' && p.mise) {
        let c = 0, t = 0;
        try {
          const mc = await db.prepare('SELECT montant FROM ec_cmouv WHERE cle = ?').bind(`cqm-${iso}-${p.user_id}-c`).first();
          if (mc) c = Math.abs(mc.montant || 0);
        } catch (e) {}
        try {
          const mt = await db.prepare('SELECT montant FROM ec_mouv WHERE cle = ?').bind(`cqm-${iso}-${p.user_id}-t`).first();
          if (mt) t = Math.abs(mt.montant || 0);
        } catch (e) {}
        if (!c && !t) c = Math.round(p.mise);
        ops.push(...opsRembourse(db, p.user_id, parisJour(), c, t,
          `Mise rendue : pronostic du concours Quinté+ du ${isoVersFr(iso)} supprimé, cheval absent des partants officiels, à refaire`,
          `cqr-${iso}-${p.user_id}`));
      }
      ops.push(
        db.prepare('INSERT INTO concours_corrections (date, user_id, ancien, nouveau, motif, par) VALUES (?, ?, ?, ?, ?, 0)')
          .bind(iso, p.user_id, p.chevaux, '[]', 'Pronostic supprimé : cheval absent des partants officiels, à refaire'),
        db.prepare(`DELETE FROM ${T} WHERE date = ? AND user_id = ?`).bind(iso, p.user_id),
      );
      await db.batch(ops);
      supprimes++;
    }
  }
  return supprimes;
}

// 31/12/2026 (Bruno) : son pronostic du concours du 01/01/2027 a été fait pour
// la course d'après-demain, sans numéro absent des partants : il demande de le
// supprimer pour le refaire. On supprime seulement le pronostic de
// l'administrateur déposé avant sa demande (18 h 17, heure de Paris), dans les
// deux concours, avec la mise Turf Manager rendue et la suppression tracée.
// Un pronostic refait après coup porte une heure de saisie plus tardive et
// n'est jamais touché ; les autres membres ne sont pas concernés.
export async function supprimerPronoAdmin01Janvier(db, iso, j) {
  if (iso !== '2027-01-01' || !j || j.statut === 'calcule') return 0;
  const adm = await db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").first();
  if (!adm) return 0;
  let supprimes = 0;
  await initCorrections(db);
  for (const T of ['concours_pronos', 'concours_pronos_tm']) {
    let p = null;
    try { p = await db.prepare(`SELECT * FROM ${T} WHERE date = ? AND user_id = ? AND saisi <= '2026-12-31 17:17:44'`).bind(iso, adm.id).first(); } catch (e) { continue; }
    if (!p) continue;
    const ops = [];
    if (T === 'concours_pronos_tm' && p.mise) {
      let c = 0, t = 0;
      try {
        const mc = await db.prepare('SELECT montant FROM ec_cmouv WHERE cle = ?').bind(`cqm-${iso}-${p.user_id}-c`).first();
        if (mc) c = Math.abs(mc.montant || 0);
      } catch (e) {}
      try {
        const mt = await db.prepare('SELECT montant FROM ec_mouv WHERE cle = ?').bind(`cqm-${iso}-${p.user_id}-t`).first();
        if (mt) t = Math.abs(mt.montant || 0);
      } catch (e) {}
      if (!c && !t) c = Math.round(p.mise);
      ops.push(...opsRembourse(db, p.user_id, parisJour(), c, t,
        `Mise rendue : pronostic du concours Quinté+ du ${isoVersFr(iso)} supprimé à la demande de Bruno, fait pour une autre course, à refaire`,
        `cqr-${iso}-${p.user_id}`));
    }
    ops.push(
      db.prepare('INSERT INTO concours_corrections (date, user_id, ancien, nouveau, motif, par) VALUES (?, ?, ?, ?, ?, 0)')
        .bind(iso, p.user_id, p.chevaux, '[]', 'Pronostic supprimé à la demande de Bruno : fait pour une autre course, à refaire'),
      db.prepare(`DELETE FROM ${T} WHERE date = ? AND user_id = ?`).bind(iso, p.user_id),
    );
    await db.batch(ops);
    supprimes++;
  }
  return supprimes;
}

// ---------- Le Quinté+ du jour d'après le PMU ----------
export async function courseDuJour(db, iso) {
  const ligne = await db.prepare('SELECT * FROM concours_jours WHERE date = ?').bind(iso).first();
  if (ligne && ligne.statut === 'calcule') return ligne;
  const d = isoVersPmu(iso);
  const prog = await cache(db, 'prog-' + d, 60, () => get(`${BASE}/${d}`));
  for (const r of (prog && prog.programme && prog.programme.reunions) || []) {
    for (const c of r.courses || []) {
      if (!(c.paris || []).some((p) => p.codePari === 'QUINTE_PLUS')) continue;
      const parts = await cache(db, `part-${d}-R${r.numOfficiel}C${c.numOrdre}`, 600, () => get(`${BASE}/${d}/R${r.numOfficiel}/C${c.numOrdre}/participants`));
      const partants = ((parts && parts.participants) || []).map((p) => ({ n: p.numPmu, nom: p.nom, np: p.statut === 'NON_PARTANT' })).sort((a, b) => a.n - b.n);
      const G = groupesArrivee(c), arrivee = G.flat(); // dead-heat : tous les chevaux, ex aequo compris
      const hippo = (r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || '';
      await db.prepare(`INSERT INTO concours_jours (date, reunion, course, hippodrome, libelle, heure, partants, arrivee, groupes, maj) VALUES (?,?,?,?,?,?,?,?,?,datetime('now'))
        ON CONFLICT(date) DO UPDATE SET reunion=excluded.reunion, course=excluded.course, hippodrome=excluded.hippodrome, libelle=excluded.libelle,
        heure=excluded.heure, partants=excluded.partants, arrivee=excluded.arrivee, groupes=excluded.groupes, maj=excluded.maj`)
        .bind(iso, r.numOfficiel, c.numOrdre, hippo, c.libelle || '', c.heureDepart || null, JSON.stringify(partants), JSON.stringify(arrivee), JSON.stringify(G)).run();
      const jour = await db.prepare('SELECT * FROM concours_jours WHERE date = ?').bind(iso).first();
      try { await nettoyerPronosImpossibles(db, iso, jour); } catch (e) { /* repris au prochain passage */ }
      try { await supprimerPronoAdmin01Janvier(db, iso, jour); } catch (e) { /* repris au prochain passage */ }
      return jour;
    }
  }
  if (ligne) { try { await nettoyerPronosImpossibles(db, iso, ligne); } catch (e) { /* repris au prochain passage */ } try { await supprimerPronoAdmin01Janvier(db, iso, ligne); } catch (e) { /* repris au prochain passage */ } }
  return ligne || null;
}

// ---------- Les joueurs du site (TCR, ALGO, PERSO, Études Quinté, Formule du membre) ----------
// Ils jouent automatiquement, sont classés comme les membres, mais ne montent jamais sur le podium.
export const ROBOTS = [
  { cle: 'tcr', pseudo: 'TCR' }, { cle: 'algo', pseudo: 'ALGO' }, { cle: 'perso', pseudo: 'PERSO' },
  { cle: 'etudes', pseudo: 'Études Quinté' }, { cle: 'formule', pseudo: 'Formule du membre' },
];
async function idsRobots(db) {
  const out = {};
  for (const r of ROBOTS) {
    const mail = `robot-${r.cle}@n-turf.site`;
    let u = await db.prepare('SELECT id FROM users WHERE email = ?').bind(mail).first();
    if (!u) {
      // compte sans mot de passe utilisable : personne ne peut s'y connecter
      await db.prepare("INSERT OR IGNORE INTO users (pseudo, pseudo_lc, email, pass_hash, pass_salt, role) VALUES (?, ?, ?, '!', '!', 'robot')")
        .bind(r.pseudo, 'robot:' + r.cle, mail).run();
      u = await db.prepare('SELECT id FROM users WHERE email = ?').bind(mail).first();
    }
    if (u) out[r.cle] = u.id;
  }
  return out;
}
async function listesRobots(db, iso, j) {
  const partants = JSON.parse(j.partants || '[]').filter((p) => !p.np).map((p) => p.n);
  const huit = (L) => { const x = (L || []).map(Number).filter((n) => partants.includes(n)); return [...new Set(x)].slice(0, 8); };
  const out = {};
  const q = await lireContenu(db, 'quinte-' + iso);
  const ap = (q && q.approches) || {};
  out.tcr = huit(ap.TCR && ap.TCR.selection);
  out.algo = huit(ap.ALGO && ap.ALGO.selection);
  out.perso = huit((ap.PERSO && ap.PERSO.selection) || (q && q.perso));
  out.etudes = huit(ETUDES[iso]);
  try {
    // Formule du membre : seulement si le Quinté est au trot ; limite du recul s'il y en a un, sinon recul fictif
    const d = isoVersPmu(iso);
    const prog = await cache(db, 'prog-' + d, 600, () => get(`${BASE}/${d}`));
    const reu = ((prog && prog.programme && prog.programme.reunions) || []).find((r) => r.numOfficiel === j.reunion);
    const c = reu && (reu.courses || []).find((x) => x.numOrdre === j.course);
    if (c && estTrot(c)) {
      const parts = await cache(db, `part-${d}-R${j.reunion}C${j.course}`, 600, () => get(`${BASE}/${d}/R${j.reunion}/C${j.course}/participants`));
      const ch = chevauxFormule(parts);
      if (ch.length) {
        const lim = limites(c.conditions);
        const g = ch.map((h) => h.gains);
        const L = lim.recul ? lim.recul : Math.round((Math.min(...g) + Math.max(...g)) / 2);
        out.formule = huit(classer(ch, L).map((x) => x.n));
      }
    }
  } catch (e) {}
  return out;
}
// Inscrit (ou met à jour jusqu'à la clôture) le pronostic des joueurs du site
export async function ajouterRobots(db, iso, j) {
  if (!j) return;
  const ids = await idsRobots(db);
  const L = await listesRobots(db, iso, j);
  const ouvert = j.statut !== 'calcule' && j.heure && Date.now() < j.heure - 5 * 60000;
  const q = [];
  for (const r of ROBOTS) {
    const ch = L[r.cle];
    if (!ids[r.cle] || !ch || ch.length !== 8) continue;
    q.push(db.prepare(`INSERT INTO concours_pronos (date, user_id, chevaux, saisi) VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(date, user_id) DO ${ouvert ? 'UPDATE SET chevaux = excluded.chevaux, saisi = excluded.saisi' : 'NOTHING'}`).bind(iso, ids[r.cle], JSON.stringify(ch)));
  }
  if (q.length) await db.batch(q);
}

// Calcule tous les pronostics du jour dès que les rapports définitifs sont publiés
export async function calculerSiPret(db, iso) {
  let j;
  try { j = await courseDuJour(db, iso); } catch (e) { return null; }
  if (!j || j.statut === 'calcule') return j;
  const arr = JSON.parse(j.arrivee || '[]');
  if (arr.length < 5) return j;
  const d = isoVersPmu(iso);
  // clé à part (rapq-) : jamais prolongée, on relit le PMU chaque minute jusqu'aux rapports Quinté+
  const blocs = await cache(db, `rapq-${d}-R${j.reunion}C${j.course}`, 60, () => get(`${BASE}/${d}/R${j.reunion}/C${j.course}/rapports-definitifs`));
  const R = lireRapportsConcours(blocs);
  if (!R.qi.d && !R.qi.o) return j; // rapports pas encore définitifs
  const np = JSON.parse(j.partants || '[]').filter((p) => p.np).map((p) => p.n);
  let G = []; try { G = JSON.parse(j.groupes || '[]'); } catch (e) {}
  const V = G.length ? variantesArrivee(G) : [arr];
  R.variantes = V.length > 1 ? V : undefined; // gardé avec les rapports (affichage « ex aequo »)
  try { await ajouterRobots(db, iso, j); } catch (e) {}
  const maj = [];
  for (const T of ['concours_pronos', 'concours_pronos_tm']) {
    const pr = await db.prepare(`SELECT * FROM ${T} WHERE date = ?`).bind(iso).all();
    for (const p of pr.results || []) {
      const ret = pronoRetenu(JSON.parse(p.chevaux), np, formatDu(iso));
      const c = calculer(ret, arr, R, formatDu(iso), V);
      // Turf Manager en fers : seuls les paris choisis comptent, les gains vont dans la trésorerie de concours
      if (T === 'concours_pronos_tm' && p.jeux) {
        const noms = jeuxValides(JSON.parse(p.jeux)).map((k) => JEUX_TM[k]);
        c.detail = c.detail.filter((x) => noms.includes(x.pari));
        c.gains = r2(c.detail.reduce((t, x) => t + x.fers, 0));
        if (!p.paye && c.gains > 0) maj.push(...cmouv(db, p.user_id, parisJour(), 'gain', c.gains, `🏆 Concours Quinté+ du ${isoVersFr(iso)} : gains`, `cqg-${iso}-${p.user_id}`));
        maj.push(db.prepare(`UPDATE ${T} SET paye = 1 WHERE date = ? AND user_id = ?`).bind(iso, p.user_id));
      }
      maj.push(db.prepare(`UPDATE ${T} SET retenu = ?, gains = ?, detail = ? WHERE date = ? AND user_id = ?`)
        .bind(JSON.stringify(ret), c.gains, JSON.stringify(c.detail), iso, p.user_id));
    }
  }
  maj.push(db.prepare("UPDATE concours_jours SET rapports = ?, statut = 'calcule', maj = datetime('now') WHERE date = ?").bind(JSON.stringify(R), iso));
  await db.batch(maj);
  try { await db.prepare("DELETE FROM pmu_cache WHERE cle = 'bandeau'").run(); } catch (e) {}
  return await db.prepare('SELECT * FROM concours_jours WHERE date = ?').bind(iso).first();
}

// ---------- Classements : gains moins mises ----------
// À partir de son premier pronostic (du mois pour le Globe), la mise du jour (171,50 ou 370 fers selon le format) est retirée chaque jour de Quinté+ calculé, joué ou non.
function ajoute(iso, k) { const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); }
export function bornesSemaine(iso) { const t = new Date(iso + 'T12:00:00Z'); const j = (t.getUTCDay() + 6) % 7; return [ajoute(iso, -j), ajoute(iso, 6 - j)]; }
export function bornesMois(iso) { const [a, m] = iso.split('-').map(Number); const fin = new Date(Date.UTC(a, m, 0)).getUTCDate(); return [`${a}-${String(m).padStart(2, '0')}-01`, `${a}-${String(m).padStart(2, '0')}-${String(fin).padStart(2, '0')}`]; }
// 31/12/2026 (Bruno) : bilan annuel clôturé au 31 décembre, nouveau bilan à zéro au 1er janvier,
// sans effacer les pronostics ni les résultats des années passées.
export function bornesAnnee(iso) { const a = iso.slice(0, 4); return [`${a}-01-01`, `${a}-12-31`]; }

export async function classement(db, du, au, depuisDebutPeriode, salle = 'pro', minForce = null) {
  const T = tablePronos(salle);
  const jours = ((await db.prepare("SELECT date FROM concours_jours WHERE statut = 'calcule' AND date BETWEEN ? AND ? ORDER BY date").bind(du, au).all()).results || []).map((x) => x.date);
  const rows = (await db.prepare(`SELECT p.user_id, u.pseudo, u.role, p.date, p.gains${salle === 'tm' ? ', p.mise' : ''} FROM ${T} p JOIN users u ON u.id = p.user_id
    WHERE p.date BETWEEN ? AND ?`).bind(depuisDebutPeriode ? du : '0000', au).all()).results || [];
  // 21/12/2026 : Turf Manager en fers — chaque joueur paie la mise de SES paris, seulement les jours où il joue
  if (salle === 'tm') {
    const M = new Map();
    for (const r of rows) {
      if (r.date < du || !jours.includes(r.date)) continue;
      let x = M.get(r.user_id);
      if (!x) { x = { id: r.user_id, pseudo: pseudoAffiche(r.pseudo), robot: r.role === 'robot', gains: 0, mises: 0, joues: 0, jouesFers: 0 }; M.set(r.user_id, x); }
      x.gains += r.gains || 0; x.mises += r.mise != null ? r.mise : miseDu(r.date); x.joues++; if (r.mise != null) x.jouesFers++;
    }
    const L = [...M.values()].map((x) => ({ ...x, jours: x.joues, gains: r2(x.gains), mises: r2(x.mises), net: r2(x.gains - x.mises) }))
      .sort((a, b) => b.net - a.net || b.gains - a.gains || a.pseudo.localeCompare(b.pseudo));
    return { jours, liste: L };
  }
  // 21/12/2026 (Bruno : « il faut que ce soit équitable ») : la mise ne compte que les jours où le joueur a joué,
  // et l'on classe sur ce que rapporte chaque fer misé (gains ÷ mises), avec un minimum de pronostics pour être classé :
  // 3 dans la semaine, 10 dans le mois (Globe de Cristal). Avant, la mise courait depuis le premier pronostic du joueur :
  // celui qui n'avait joué qu'une fois passait devant les réguliers.
  const J = new Map();
  for (const r of rows) {
    if (r.date < du || !jours.includes(r.date)) continue;
    let x = J.get(r.user_id);
    if (!x) { x = { id: r.user_id, pseudo: pseudoAffiche(r.pseudo), robot: r.role === 'robot', gains: 0, mises: 0, joues: 0 }; J.set(r.user_id, x); }
    x.gains += r.gains || 0; x.mises += miseDu(r.date); x.joues++;
  }
  const min = minForce || (depuisDebutPeriode ? MIN_MOIS : MIN_SEMAINE);
  const T2 = [...J.values()].map((x) => ({ ...x, jours: jours.length, gains: r2(x.gains), mises: r2(x.mises), net: r2(x.gains - x.mises), rend: x.mises ? Math.round(x.gains / x.mises * 100) / 100 : 0, min }));
  const liste = T2.filter((x) => x.joues >= min).sort((a, b) => b.rend - a.rend || b.net - a.net || a.pseudo.localeCompare(b.pseudo));
  const nonClasses = T2.filter((x) => x.joues < min).sort((a, b) => b.joues - a.joues || b.rend - a.rend || a.pseudo.localeCompare(b.pseudo));
  return { jours, liste, nonClasses, min };
}
export const MIN_SEMAINE = 3, MIN_MOIS = 10;

export async function classementJour(db, iso, salle = 'pro') {
  const rows = (await db.prepare(`SELECT u.id, u.pseudo, u.role, p.gains${salle === 'tm' ? ', p.mise' : ''} FROM ${tablePronos(salle)} p JOIN users u ON u.id = p.user_id WHERE p.date = ?`).bind(iso).all()).results || [];
  const mz = (r) => (r.mise != null ? r.mise : miseDu(iso));
  return rows.map((r) => ({ id: r.id, pseudo: pseudoAffiche(r.pseudo), robot: r.role === 'robot', joues: 1, jours: 1, mises: mz(r), gains: r2(r.gains || 0), net: r2((r.gains || 0) - mz(r)) }))
    .sort((a, b) => b.net - a.net || a.pseudo.localeCompare(b.pseudo));
}

export async function dernierJourCalcule(db) {
  const r = await db.prepare("SELECT date FROM concours_jours WHERE statut = 'calcule' ORDER BY date DESC LIMIT 1").first();
  return r ? r.date : null;
}

// 28/12/2026 (Bruno) : un gros score au concours Quinté+ doit se voir dans le bandeau, pour donner envie aux
// autres de jouer. Automatique chaque jour : dès 1 000 fers gagnés par un joueur (robots exclus), le meilleur
// score du dernier jour calculé est annoncé le jour même, puis le lendemain comme score d'hier, et pas plus loin.
export const SEUIL_GROS_SCORE = 1000;
export async function grosScoreJour(db, salle = 'pro') {
  const dj = await dernierJourCalcule(db);
  if (!dj) return null;
  const auj = parisJour(), hier = ajoute(auj, -1);
  if (dj !== auj && dj !== hier) return null;
  const L = (await classementJour(db, dj, salle)).filter((x) => !x.robot && x.gains >= SEUIL_GROS_SCORE)
    .sort((a, b) => b.gains - a.gains || a.pseudo.localeCompare(b.pseudo));
  if (!L.length) return null;
  return { date: dj, quand: dj === auj ? "aujourd'hui" : 'hier', pseudo: L[0].pseudo, gains: L[0].gains, net: L[0].net };
}

// 28/12/2026 (Bruno) : flash spécial sur la page des pronostics quand Bruno fait mieux que TCR et ALGO
// au concours Quinté+ du jour (son meilleur score, Turf Manager ou pronostics, contre les deux joueurs
// du site). Automatique, le jour même puis le lendemain, et seulement si c'est vrai : aucun flash sinon.
// On annonce le résultat, jamais la méthode ni la provenance des pronostics.
export async function flashBrunoJour(db) {
  const dj = await dernierJourCalcule(db);
  if (!dj) return null;
  const auj = parisJour(), hier = ajoute(auj, -1);
  if (dj !== auj && dj !== hier) return null;
  const robots = (await db.prepare(`SELECT u.pseudo, p.gains FROM concours_pronos p JOIN users u ON u.id = p.user_id
    WHERE p.date = ? AND u.role = 'robot' AND u.pseudo IN ('TCR', 'ALGO')`).bind(dj).all()).results || [];
  const tcr = robots.find((r) => r.pseudo === 'TCR'), algo = robots.find((r) => r.pseudo === 'ALGO');
  if (!tcr || !algo) return null;
  // Comparaison en bénéfice net (gains moins la mise), le chiffre que Bruno annonce lui-même
  let bruno = null;
  for (const T of ['concours_pronos_tm', 'concours_pronos']) {
    const r = await db.prepare(`SELECT p.gains, ${T === 'concours_pronos_tm' ? 'p.mise' : 'NULL AS mise'} FROM ${T} p JOIN users u ON u.id = p.user_id
      WHERE p.date = ? AND u.role = 'admin'`).bind(dj).first();
    if (r && r.gains != null) {
      const net = r2(r.gains - (r.mise != null ? r.mise : miseDu(dj)));
      if (bruno === null || net > bruno) bruno = net;
    }
  }
  if (bruno === null) return null;
  const gTcr = r2((tcr.gains || 0) - miseDu(dj)), gAlgo = r2((algo.gains || 0) - miseDu(dj));
  if (!(bruno > gTcr && bruno > gAlgo)) return null;
  return { date: dj, quand: dj === auj ? "aujourd'hui" : 'hier', gains: bruno, tcr: gTcr, algo: gAlgo };
}

// ---------- Corrections exceptionnelles de l'administrateur (toujours tracées) ----------
let _pret_initCorrections = false;
export async function initCorrections(db) {
  if (_pret_initCorrections) return; // une seule fois par instance (évite de relire la base à chaque requête)
  await db.prepare(`CREATE TABLE IF NOT EXISTS concours_corrections (
    id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, user_id INTEGER NOT NULL, ancien TEXT, nouveau TEXT NOT NULL,
    motif TEXT, par INTEGER NOT NULL, quand TEXT NOT NULL DEFAULT (datetime('now')))`).run();
  _pret_initCorrections = true;
}

// ---------- Synthèse collective des pronostics des membres ----------
// Brute : combien de joueurs citent chaque cheval (et à quel rang en moyenne).
// Pondérée : chaque citation vaut le « poids » du joueur, calculé sur ses courses passées du concours :
//   on compte combien de ses 8 chevaux finissent dans les 5 premiers, course après course.
//   Un nouveau joueur part à 1 (comme tout le monde) ; son poids ne bouge que petit à petit,
//   car on lui ajoute 10 courses « moyennes » fictives : il faut beaucoup de courses pour peser lourd.
//   Le poids reste entre 0,5 et 2.
export const K_FIABILITE = 10;
export async function poidsJoueurs(db, avant, salle = 'pro') {
  const rows = (await db.prepare(`SELECT p.user_id, p.chevaux, j.arrivee FROM ${tablePronos(salle)} p
    JOIN concours_jours j ON j.date = p.date JOIN users u ON u.id = p.user_id
    WHERE j.statut = 'calcule' AND p.date < ? AND u.role != 'robot'`).bind(avant).all()).results || [];
  const S = new Map(); let tot = 0, nb = 0;
  for (const r of rows) {
    const top5 = JSON.parse(r.arrivee || '[]').slice(0, 5), ch = JSON.parse(r.chevaux || '[]');
    const t = ch.filter((h) => top5.includes(h)).length;
    const x = S.get(r.user_id) || { courses: 0, touches: 0 }; x.courses++; x.touches += t; S.set(r.user_id, x);
    tot += t; nb++;
  }
  const moy = nb ? tot / nb : 0;
  const out = new Map();
  for (const [id, x] of S) {
    const lisse = moy ? (x.touches + K_FIABILITE * moy) / (x.courses + K_FIABILITE) : 0;
    const poids = moy ? Math.min(2, Math.max(0.5, lisse / moy)) : 1;
    out.set(id, { courses: x.courses, touches: x.touches, poids: Math.round(poids * 100) / 100 });
  }
  return { parJoueur: out, moyenne: Math.round(moy * 100) / 100, courses: nb };
}

export async function syntheseCollective(db, iso, salle = 'pro') {
  const rows = (await db.prepare(`SELECT p.user_id, u.pseudo, p.chevaux FROM ${tablePronos(salle)} p JOIN users u ON u.id = p.user_id
    WHERE p.date = ? AND u.role != 'robot'`).bind(iso).all()).results || [];
  const N = rows.length;
  const P = await poidsJoueurs(db, iso, salle);
  const C = new Map();
  const joueurs = [];
  for (const r of rows) {
    const ch = JSON.parse(r.chevaux || '[]');
    const pj = P.parJoueur.get(r.user_id) || { courses: 0, touches: 0, poids: 1 };
    joueurs.push({ pseudo: pseudoAffiche(r.pseudo), courses: pj.courses, touches: pj.touches, poids: pj.poids });
    ch.forEach((h, i) => {
      const x = C.get(h) || { n: h, nb: 0, rangs: 0, points: 0 };
      x.nb++; x.rangs += i + 1; x.points += pj.poids; C.set(h, x);
    });
  }
  const L = [...C.values()].map((x) => ({ n: x.n, nb: x.nb, rangMoyen: Math.round(x.rangs / x.nb * 10) / 10, points: Math.round(x.points * 10) / 10 }));
  const brute = L.slice().sort((a, b) => b.nb - a.nb || a.rangMoyen - b.rangMoyen || a.n - b.n);
  const ponderee = L.slice().sort((a, b) => b.points - a.points || a.rangMoyen - b.rangMoyen || a.n - b.n);
  const seuil = Math.ceil(N / 2);
  return {
    participants: N,
    brute, ponderee,
    consensus: N >= 2 ? brute.filter((x) => x.nb >= seuil).map((x) => x.n) : [],
    divergences: N >= 2 ? brute.filter((x) => x.nb === 1).map((x) => x.n) : [],
    joueurs: joueurs.sort((a, b) => b.poids - a.poids || b.courses - a.courses || a.pseudo.localeCompare(b.pseudo)),
    moyenne: P.moyenne, coursesHistorique: P.courses, k: K_FIABILITE,
  };
}
