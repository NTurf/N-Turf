// LA BALANÇOIRE — jeu virtuel pédagogique (cahier des charges du 30/11/2026, partie 2)
// Une interface de site de paris (programme, course, type de pari, chevaux, ticket, PARIER), mais en « neurones » :
// unité fictive sans valeur, aucun argent réel. Mise minimum 0,25 neurone par combinaison.
// Budget : 20 neurones PAR COURSE (Bruno, 25/12/2026). À la prise du premier pari sur une course, si le capital
// est sous 20, Picsou prête le complément pour revenir à 20 (dette), jamais au-delà ; mais aucun plafond dur
// d'engagement : un gros ticket payé avec le capital accumulé du joueur est permis.
// Le crédit non utilisé et les gains restent acquis. La dette baisse seulement par remboursement volontaire.
// Banque de Picsou : réserve où le joueur met ses gains à l'abri, et d'où il peut les retirer pour rejouer.
// Clôture des paris 5 minutes avant le départ. Gains crédités seulement avec les rapports définitifs PMU (pour 1 € × mise).
// Les calculs Tiercé / Quarté+ / Quinté+ / Trio / Couplés / 2 sur 4 / Super 4 / Simples passent par le moteur des tickets
// du site (_ntt.js : règlement PMU des non-partants, bonus, rapports en attente). Couplé ordre, Trio ordre et Multi : ici.
import { BASE, cache, get, detailCourse, rapportsVariante } from './_pmu.js';
import NTT from './_ntt.js';

export const CREDIT = 20, MISE_MIN = 1, CLOTURE = 5 * 60000;
// Tarifs réels PMU (Bruno, 18/12/2026) : prix d'une combinaison en neurones. On peut jouer 1, 2, 3… fois ce prix.
// Flexi comme au PMU : 50 % sur un ticket de plusieurs combinaisons (sauf simples), et aussi 25 % au Quinté+.
// Le gain reste « rapport officiel pour 1 × mise engagée » : en Flexi, il est donc réduit d'autant.
export const TARIF = { SG: 1, SP: 1, CG: 2, CP: 2, CO: 2, TR: 2, TO: 2, DQ: 3, MU: 3, S4: 1, TI: 1, QU: 1.5, QN: 2, P5: 2 };
export function flexisPermis(t, nb, nChevaux) {
  if (t === 'SG' || t === 'SP') return [];
  if (!(nb > 1 || (t === 'MU' && nChevaux > 4))) return [];
  // Multi : Flexi 50 % et 25 % sur les formules à plusieurs combinaisons (combiné, champ réduit/total), comme au PMU
  // 2 sur 4 : Flexi 50 % et 25 % aussi, comme au PMU.
  return (t === 'QN' || t === 'P5' || t === 'DQ' || (t === 'MU' && nb > 1)) ? [0.25, 0.5] : [0.5]; // Super Pick 5 : Flexi 50 % et 25 % dès 2 combinaisons, comme au PMU
}
// Remise à zéro de La Balançoire (Bruno, 18/12/2026) : au premier passage du 19/12, cagnottes, dettes, sélections,
// mouvements, classements et statistiques repartent de zéro. Avant, les sélections du 19/12 attendent minuit.
export const RAZ_JOUR = '2026-12-19';
let _raz = false;
export async function razSiBesoin(db) {
  if (_raz || jourParis() < RAZ_JOUR) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS bj_meta (k TEXT PRIMARY KEY, v TEXT)').run();
  const moi = await db.prepare("INSERT OR IGNORE INTO bj_meta (k, v) VALUES ('raz', ?)").bind(RAZ_JOUR).run();
  if (moi && moi.meta && moi.meta.changes) await db.batch([db.prepare('DELETE FROM bj_paris'), db.prepare('DELETE FROM bj_mouv'), db.prepare('DELETE FROM bj_comptes')]);
  _raz = true;
}
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
export const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

// Types de paris : code PMU, nombre de chevaux du pari, nom dans le moteur des tickets, formules permises
export const TYPES = {
  SG: { nom: 'Simple gagnant', court: 'SG', code: 'SIMPLE_GAGNANT', k: 1, ntt: 'Simple gagnant', f: ['unitaire'] },
  SP: { nom: 'Simple placé', court: 'SP', code: 'SIMPLE_PLACE', k: 1, ntt: 'Simple placé', f: ['unitaire'] },
  CG: { nom: 'Couplé gagnant', court: 'CG', code: 'COUPLE_GAGNANT', k: 2, ntt: 'Couplé gagnant', f: ['unitaire', 'reduit', 'total'] },
  CP: { nom: 'Couplé placé', court: 'CP', code: 'COUPLE_PLACE', k: 2, ntt: 'Couplé placé', f: ['unitaire', 'reduit', 'total'] },
  CO: { nom: 'Couplé ordre', court: 'CO', code: 'COUPLE_ORDRE', k: 2, ordre: true, f: ['unitaire', 'reduit', 'total'] },
  TR: { nom: 'Trio', court: 'Trio', code: 'TRIO', k: 3, ntt: 'Trio', f: ['unitaire', 'reduit', 'total'] },
  TO: { nom: 'Trio ordre', court: 'TO', code: 'TRIO_ORDRE', k: 3, ordre: true, f: ['unitaire', 'reduit', 'total'] },
  DQ: { nom: '2 sur 4', court: '2/4', code: 'DEUX_SUR_QUATRE', k: 2, ntt: '2 sur 4', f: ['unitaire', 'reduit', 'total'] },
  MU: { nom: 'Multi', court: 'Multi', code: 'MULTI', k: 4, max: 7, f: ['unitaire', 'combine', 'reduit', 'total'] }, // Multi en 4/5/6/7 (champ « en » du jeu) : unitaire, combiné, champ réduit/total (25/12/2026, vrais tarifs PMU : 3 neurones la combinaison)
  S4: { nom: 'Super 4', court: 'S4', code: 'SUPER_QUATRE', k: 4, ordre: true, ntt: 'Super 4', f: ['unitaire', 'reduit', 'total'] },
  TI: { nom: 'Tiercé', court: 'Tiercé', code: 'TIERCE', k: 3, ntt: 'Tiercé', f: ['unitaire', 'reduit', 'total'] },
  QU: { nom: 'Quarté+', court: 'Quarté+', code: 'QUARTE_PLUS', k: 4, ntt: 'Quarté+', f: ['unitaire', 'reduit', 'total'] },
  QN: { nom: 'Quinté+', court: 'Quinté+', code: 'QUINTE_PLUS', k: 5, ntt: 'Quinté+', f: ['unitaire', 'reduit', 'total'] },
  // Pick 5 (30/12/2026, Bruno) : équivaut à un Quinté, proposé par le réducteur de chevaux
  // uniquement sur la course du Pick 5 et sur celle du Quinté+ (voir parisCourse).
  // Tarif du site : 2 neurones la ligne de 5 chevaux, règlement par le moteur des tickets.
  P5: { nom: 'Super Pick 5', court: 'Pick 5', code: 'SUPER_PICK_5', k: 5, ntt: 'Super Pick 5', f: ['unitaire', 'reduit', 'total'] },
};
export const ORDRE = ['SG', 'SP', 'CG', 'CP', 'CO', 'TR', 'TO', 'DQ', 'MU', 'S4', 'TI', 'QU', 'QN', 'P5'];
// paris proposés par le PMU sur une course (E_… = mêmes paris sur internet, MINI_MULTI = Multi)
export function parisCourse(c) {
  const codes = new Set((c.paris || []).map((p) => String(p.codePari || '').replace(/^E_/, '').replace(/^MINI_MULTI$/, 'MULTI')));
  const L = ORDRE.filter((t) => t !== 'P5' && codes.has(TYPES[t].code));
  // Pick 5 (30/12/2026, Bruno) : uniquement sur la course du Pick 5 et sur celle du Quinté+,
  // jamais sur les autres courses. La page ne le montre que dans le réducteur de chevaux.
  if (codes.has('QUINTE_PLUS') || [...codes].some((x) => /PICK/.test(x))) L.push('P5');
  return L;
}

let _pret = false;
export async function prepJeu(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS bj_comptes (user_id INTEGER PRIMARY KEY, capital REAL NOT NULL DEFAULT 0, banque REAL NOT NULL DEFAULT 0,
      dette REAL NOT NULL DEFAULT 0, jour TEXT NOT NULL DEFAULT '', cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS bj_paris (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, jour TEXT NOT NULL,
      reunion INTEGER NOT NULL, course INTEGER NOT NULL, hippo TEXT, heure INTEGER, t TEXT NOT NULL, formule TEXT NOT NULL, jeu TEXT NOT NULL,
      nb INTEGER NOT NULL, mise REAL NOT NULL, total REAL NOT NULL, statut TEXT NOT NULL DEFAULT 'attente', gains REAL, detail TEXT, essai INTEGER,
      cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS bjp_user ON bj_paris (user_id, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS bjp_statut ON bj_paris (statut, jour, reunion, course)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS bj_mouv (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, quand TEXT NOT NULL DEFAULT (datetime('now')),
      type TEXT NOT NULL, montant REAL NOT NULL, texte TEXT, pari_id INTEGER)`),
    db.prepare('CREATE INDEX IF NOT EXISTS bjm_user ON bj_mouv (user_id, id)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS bj_budgets (user_id INTEGER NOT NULL, jour TEXT NOT NULL, reunion INTEGER NOT NULL,
      course INTEGER NOT NULL, pret REAL NOT NULL DEFAULT 0, quand TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, jour, reunion, course))`),
  ]);
  _pret = true;
}

// Compte du joueur. Plus de renouvellement quotidien : le budget de 20 neurones est par course (budgetCourse).
export async function compte(db, uid) {
  await db.prepare('INSERT OR IGNORE INTO bj_comptes (user_id) VALUES (?)').bind(uid).run();
  const c = await db.prepare('SELECT * FROM bj_comptes WHERE user_id = ?').bind(uid).first();
  const e = await db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS t FROM bj_paris WHERE user_id = ? AND statut = 'attente'").bind(uid).first();
  // jours de jeu depuis l'arrivée dans le jeu (jours où le joueur a fait au moins une sélection) : affichés avec la dette
  const jj = await db.prepare('SELECT COUNT(DISTINCT jour) AS n FROM bj_paris WHERE user_id = ?').bind(uid).first();
  // Régularisation récente par l'administrateur (25/12/2026, cas Antoine) : le joueur doit la voir
  // en bandeau dès l'ouverture du jeu, pas seulement en fouillant ses mouvements.
  let reg = null;
  try { reg = await db.prepare(`SELECT m.quand, m.montant, m.texte, m.pari_id, p.jour AS pjour, p.reunion, p.course, p.hippo,
      p.total AS pmise, p.statut AS pstatut, p.jeu AS pjeu, p.t AS pt,
      COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type = 'gain'), 0) AS crediteGain,
      COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type IN ('ajustement', 'correction')), 0) AS crediteRegul
    FROM bj_mouv m LEFT JOIN bj_paris p ON p.id = m.pari_id
    WHERE m.user_id = ? AND m.type IN ('ajustement', 'correction') AND m.montant > 0 AND m.quand >= datetime('now', '-14 days')
    ORDER BY m.id DESC LIMIT 1`).bind(uid).first(); } catch (e) { /* pas encore de mouvements */ }
  let regPari = null;
  if (reg && reg.pari_id) { let nom = reg.pt; try { nom = nomJeu(JSON.parse(reg.pjeu)) || reg.pt; } catch (e) { /* type brut */ }
    regPari = { id: reg.pari_id, jour: reg.pjour, r: reg.reunion, c: reg.course, hippo: reg.hippo, nom, statut: reg.pstatut,
      mise: r2(reg.pmise), crediteGain: r2(reg.crediteGain), crediteRegul: r2(reg.crediteRegul),
      credite: r2(r2(reg.crediteGain) + r2(reg.crediteRegul)) }; }
  return { capital: r2(c.capital), banque: r2(c.banque), dette: r2(c.dette), joursJeu: (jj && jj.n) || 0, engages: r2(e.t), enAttente: e.n, depuis: c.cree, budgetCourse: CREDIT,
    regularisation: reg ? { quand: reg.quand, montant: r2(reg.montant), texte: reg.texte, pari: regPari } : null };
}

// Total déjà engagé par le joueur sur une course (paris non annulés)
export async function engagesCourse(db, uid, jour, R, Cn) {
  const e = await db.prepare("SELECT COALESCE(SUM(total), 0) AS t FROM bj_paris WHERE user_id = ? AND jour = ? AND reunion = ? AND course = ? AND statut != 'annule'")
    .bind(uid, jour, R, Cn).first();
  return r2(e && e.t);
}

// Budget de la course : au premier pari pris sur la course, si le capital est sous 20, Picsou prête le complément
// pour revenir à 20 (dette += complément, mouvement 'pret'). Une seule fois par course et par joueur (bj_budgets,
// insertion idempotente) ; capital déjà ≥ 20 (gains) : aucun prêt. Renvoie le prêt accordé (0 sinon).
export async function budgetCourse(db, uid, jour, R, Cn) {
  const ins = await db.prepare('INSERT OR IGNORE INTO bj_budgets (user_id, jour, reunion, course) VALUES (?, ?, ?, ?)').bind(uid, jour, R, Cn).run();
  if (!ins || !ins.meta || !ins.meta.changes) return 0; // budget déjà ouvert pour cette course
  const c = await db.prepare('SELECT capital FROM bj_comptes WHERE user_id = ?').bind(uid).first();
  const pret = r2(Math.max(0, CREDIT - (c ? c.capital : 0)));
  if (pret > 0) {
    await db.batch([
      db.prepare('UPDATE bj_comptes SET capital = ROUND(capital + ?, 2), dette = ROUND(dette + ?, 2) WHERE user_id = ?').bind(pret, pret, uid),
      db.prepare('UPDATE bj_budgets SET pret = ? WHERE user_id = ? AND jour = ? AND reunion = ? AND course = ?').bind(pret, uid, jour, R, Cn),
      db.prepare("INSERT INTO bj_mouv (user_id, type, montant, texte) VALUES (?, 'pret', ?, ?)")
        .bind(uid, pret, `Budget de la course R${R} C${Cn} : Picsou te prête ${pret.toFixed(2).replace('.', ',')} neurones pour revenir à ${CREDIT}`),
    ]);
  }
  return pret;
}

// État du budget d'une course pour l'affichage (25/12/2026, Bruno : les 20 neurones par course
// ne s'affichaient pas). Lecture seule : n'ouvre pas le budget, ne prête rien.
// ouvert = le premier pari a déjà été pris sur cette course ; pret = prêt alors accordé ;
// pretPrevu = complément que Picsou prêtera au premier pari si le capital est sous 20.
export async function etatBudgetCourse(db, uid, jour, R, Cn) {
  const b = await db.prepare('SELECT pret FROM bj_budgets WHERE user_id = ? AND jour = ? AND reunion = ? AND course = ?').bind(uid, jour, R, Cn).first();
  const c = await compte(db, uid);
  const engages = await engagesCourse(db, uid, jour, R, Cn);
  const pretPrevu = b ? 0 : r2(Math.max(0, CREDIT - c.capital));
  // dispo = disponibilité réelle sur cette course (30/12/2026, Bruno) :
  // capital actuel, déjà débité des paris posés, plus le prêt Picsou encore
  // possible si le budget n'est pas ouvert. Jamais un 20 figé après un jeu.
  return { budget: CREDIT, ouvert: !!b, pret: b ? r2(b.pret) : 0,
    pretPrevu, dispo: r2(c.capital + pretPrevu),
    capital: c.capital, dette: c.dette, engages };
}

// ---------- Programme et course ----------
export async function prog(db, iso) {
  return cache(db, 'prog-' + pmuDate(iso), 120, () => get(`${BASE}/${pmuDate(iso)}`));
}
const arriveeDe = (c) => Array.isArray(c.ordreArrivee) ? c.ordreArrivee.flatMap((x) => (Array.isArray(x) ? x : [x])) : [];
export function programme(p) {
  const now = Date.now();
  return ((p && p.programme && p.programme.reunions) || []).map((r) => ({
    r: r.numOfficiel, hippo: (r.hippodrome && (r.hippodrome.libelleCourt || r.hippodrome.libelleLong)) || ('R' + r.numOfficiel),
    pays: (r.pays && r.pays.code) || '', debut: Math.min(...(r.courses || []).map((c) => c.heureDepart || Infinity)),
    courses: (r.courses || []).map((c) => ({
      c: c.numOrdre, heure: c.heureDepart || null, discipline: c.discipline || '', libelle: c.libelle || '',
      quinte: (c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS'), pick5: (c.paris || []).some((x) => /PICK/.test(String(x.codePari || ''))), paris: parisCourse(c).length,
      etat: arriveeDe(c).length ? 'couru' : (c.heureDepart && now < c.heureDepart - CLOTURE ? 'ouvert' : 'ferme'),
    })),
  }));
}
export function courseBrute(p, R, C) {
  const reu = ((p && p.programme && p.programme.reunions) || []).find((r) => r.numOfficiel === R);
  const c = reu && (reu.courses || []).find((x) => x.numOrdre === C);
  return c ? { reu, c } : null;
}

// ---------- Les jeux ----------
const C = (n, k) => { if (k < 0 || n < k) return 0; let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return Math.round(r); };
const A = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r *= (n - i); return n >= k ? r : 0; };
function arrangements(L, k) {
  const out = [];
  const rec = (acc, rest) => { if (acc.length === k) { out.push(acc.slice()); return; } rest.forEach((n, i) => rec([...acc, n], rest.filter((_, j) => j !== i))); };
  rec([], L);
  return out;
}
// paris où le joueur peut mettre chaque base à la place de son choix
export const PLACES = ['TI', 'QU', 'QN', 'P5', 'S4', 'CO', 'TO'];
const uniq = (L) => { const o = []; for (const v of Array.isArray(L) ? L : []) { const n = +v; if (n > 0 && !o.includes(n)) o.push(n); } return o; };

// Contrôle d'un jeu envoyé par la page. partants = [{n, np}]. Renvoie { jeu } (normalisé, avec nb de combinaisons) ou { erreur }
export function controler(b, dispo, partants) {
  const T = TYPES[b && b.t];
  if (!T) return { erreur: 'Type de jeu inconnu.' };
  if (!dispo.includes(b.t)) return { erreur: `${T.nom} : ce jeu n'est pas proposé sur cette course.` };
  const f = T.f.includes(b.formule) ? b.formule : 'unitaire';
  const ok = partants.filter((p) => !p.np).map((p) => p.n);
  const chevaux = uniq(b.chevaux), bases = uniq(b.bases), associes = uniq(b.associes).filter((n) => !bases.includes(n));
  const tous = [...chevaux, ...bases, ...associes];
  const faux = tous.filter((n) => !ok.includes(n));
  if (faux.length) return { erreur: `Le ${faux.join(', ')} ${faux.length > 1 ? 'ne sont pas partants' : "n'est pas partant"}.` };
  const mise = Math.round((Number(b.mise) || 0) * 100) / 100;
  if (mise > 1000) return { erreur: 'Montant trop élevé.' };
  const tout = !!b.toutOrdre;
  const jeu = { t: b.t, formule: f, chevaux: [], bases: [], associes: [], toutOrdre: false, mise };
  let nb = 0;
  if (b.t === 'MU') {
    // Multi en 4, 5, 6 ou 7 (25/12/2026) : le champ « en » dit la taille d'une combinaison, 3 neurones chacune.
    // Unitaire : exactement « en » chevaux. Combiné : n chevaux, C(n, en) combinaisons (en 4 avec 5 chevaux = 5 × 3 = 15,
    // 6 chevaux = 45, 7 = 105, 8 = 210, comme au PMU). Champ réduit/total : bases + associés complétant à « en ».
    // Anciens jeux sans « en » : unitaire = nombre de chevaux choisis, réduit/total = en 4 (comportement d'avant).
    const en = [4, 5, 6, 7].includes(+b.en) ? +b.en : (f === 'unitaire' && chevaux.length >= 4 && chevaux.length <= 7 ? chevaux.length : 4);
    jeu.en = en;
    if (f === 'unitaire') {
      if (chevaux.length !== en) return { erreur: `Multi en ${en} unitaire : choisis exactement ${en} chevaux (ou passe en combiné pour en mettre plus).` };
      jeu.chevaux = chevaux; nb = 1;
    } else if (f === 'combine') {
      if (chevaux.length <= en) return { erreur: `Multi en ${en} combiné : choisis plus de ${en} chevaux (avec ${en} chevaux, c'est un unitaire).` };
      if (chevaux.length > 12) return { erreur: 'Multi combiné : 12 chevaux au maximum.' };
      jeu.chevaux = chevaux; nb = C(chevaux.length, en);
    } else {
      if (!bases.length || bases.length >= en) return { erreur: `Multi en ${en} ${f === 'reduit' ? 'champ réduit' : 'champ total'} : de 1 à ${en - 1} bases.` };
      const comp = f === 'total' ? ok.filter((n) => !bases.includes(n)) : associes;
      if (comp.length < en - bases.length) return { erreur: `Multi en ${en} : pas assez de chevaux en complément (il en faut au moins ${en - bases.length}).` };
      jeu.bases = bases; jeu.associes = f === 'total' ? [] : associes;
      nb = C(comp.length, en - bases.length);
    }
  } else if (f === 'unitaire') {
    const n = chevaux.length;
    if (n < T.k) return { erreur: `${T.nom} : choisis au moins ${T.k} cheva${T.k > 1 ? 'ux' : 'l'}.` };
    else if (T.k === 1) nb = n;
    else if (T.ordre) { jeu.toutOrdre = tout || n > T.k; nb = jeu.toutOrdre ? A(n, T.k) : 1; }
    else nb = n === T.k ? 1 : C(n, T.k);
    jeu.chevaux = chevaux;
  } else if (PLACES.includes(b.t) && Array.isArray(b.places) && b.places.length === T.k) {
    // Tiercé, Quarté+, Quinté+, Super 4 : chaque base à la place choisie par le joueur (ex. 5 X 15 13 X), X = ses chevaux C (réduit) ou tous les autres partants (total)
    const spec = b.places.map((v) => (/^x$/i.test(String(v)) ? 'X' : +v));
    const fixes = spec.filter((v) => v !== 'X');
    if (spec.some((v) => v !== 'X' && !(v > 0))) return { erreur: 'Place mal remplie.' };
    if (uniq(fixes).length !== fixes.length) return { erreur: 'Un même cheval ne peut pas être à deux places.' };
    const fauxP = fixes.filter((n) => !ok.includes(n));
    if (fauxP.length) return { erreur: `Le ${fauxP.join(', ')} ${fauxP.length > 1 ? 'ne sont pas partants' : "n'est pas partant"}.` };
    const nX = spec.length - fixes.length;
    if (!fixes.length || !nX) return { erreur: `${T.nom} : de 1 à ${T.k - 1} base${T.k > 2 ? 's' : ''}, et au moins une place X.` };
    const comp = f === 'total' ? ok.filter((n) => !fixes.includes(n)) : associes.filter((n) => !fixes.includes(n));
    if (comp.length < nX) return { erreur: `${T.nom} : pas assez de chevaux en complément (il en faut au moins ${nX}).` };
    jeu.bases = fixes; jeu.associes = f === 'total' ? [] : comp; jeu.places = spec;
    nb = A(comp.length, nX);
  } else {
    if (!bases.length || bases.length >= T.k) return { erreur: `${T.nom} ${f === 'reduit' ? 'réduit' : 'total'} : de 1 à ${T.k - 1} base${T.k > 2 ? 's' : ''}.` };
    const comp = f === 'total' ? ok.filter((n) => !bases.includes(n)) : associes;
    if (comp.length < T.k - bases.length) return { erreur: `${T.nom} : pas assez de chevaux en complément (il en faut au moins ${T.k - bases.length}).` };
    jeu.bases = bases; jeu.associes = f === 'total' ? [] : associes;
    const cr = C(comp.length, T.k - bases.length);
    nb = T.ordre ? cr * A(T.k, T.k) : cr;
  }
  if (!nb) return { erreur: 'Aucune combinaison.' };
  if (nb > 5000) return { erreur: `Trop de combinaisons (${nb}). Réduis ta sélection.` };
  // prix réel : 1, 2, 3… fois le tarif, ou Flexi permis
  const prix = TARIF[b.t], k = Math.round((mise / prix) * 1000) / 1000;
  const fx = flexisPermis(b.t, nb, jeu.chevaux.length);
  if (!(k >= 1 && Number.isInteger(k)) && !fx.includes(k)) {
    const nfx = (x) => String(x).replace('.', ',');
    return { erreur: `${T.nom} : ${nfx(prix)} neurone${prix > 1 ? 's' : ''} la combinaison (ou 2, 3… fois)` + (fx.length ? `, ou en Flexi ${fx.map((x) => nfx(r2(prix * x)) + ' (' + x * 100 + ' %)').join(' ou ')}.` : '.') };
  }
  if (k < 1) jeu.flexi = k;
  jeu.nb = nb; jeu.total = r2(nb * mise);
  return { jeu };
}
// jeu → ticket du moteur des tickets (_ntt.js)
function ticketNtt(j, ok) {
  const T = TYPES[j.t], base = { pari: T.ntt, mise: j.mise };
  if (j.places) return { ...base, formule: 'positions', spec: j.places, associes: j.formule === 'total' ? ok.filter((n) => !j.bases.includes(n)) : j.associes };
  if (j.formule === 'reduit') return { ...base, formule: 'reduit', bases: j.bases, associes: j.associes };
  if (j.formule === 'total') return { ...base, formule: 'reduit', bases: j.bases, associes: ok.filter((n) => !j.bases.includes(n)) };
  if (T.k > 1 && j.chevaux.length === T.k && !(T.ordre && j.toutOrdre)) return { ...base, formule: 'ligne', chevaux: j.chevaux };
  return { ...base, formule: 'combine', chevaux: j.chevaux };
}
// Écriture du jeu comme sur un ticket : « 1 2 X X X / 3 4 », « 7 - 3 », « 2 4 9 12 »
export function ecrire(j) {
  const T = TYPES[j.t];
  if (j.formule === 'unitaire' || j.formule === 'combine') return j.chevaux.join(T.ordre && !j.toutOrdre ? ' - ' : ' ');
  const suite = j.formule === 'total' ? ' / tous' : ' / ' + j.associes.join(' ');
  if (j.places) return j.places.join(' ') + suite;
  const k = j.t === 'MU' ? (j.en || 4) : T.k; // Multi : les X complètent les bases jusqu'à « en » chevaux
  const x = Array(Math.max(0, k - j.bases.length)).fill('X');
  return [...j.bases, ...x].join(' ') + suite + (PLACES.includes(j.t) ? ' (bases à toutes les places)' : '');
}

// Nom du jeu tel que le joueur l'a choisi : « Multi en 6 », « Multi en 4 combiné (6 chevaux) »,
// « Multi en 5 champ réduit »… Anciens jeux sans « en » : unitaire = chevaux choisis, réduit/total = en 4.
export function nomJeu(j) {
  if (j && j.t === 'MU') {
    const en = j.en || (j.formule === 'unitaire' ? (j.chevaux || []).length : 4);
    const base = 'Multi en ' + en;
    if (j.formule === 'combine') return `${base} combiné (${(j.chevaux || []).length} chevaux)`;
    if (j.formule === 'reduit') return base + ' champ réduit';
    if (j.formule === 'total') return base + ' champ total';
    return base;
  }
  return (TYPES[j && j.t] || {}).nom || (j && j.t) || '';
}

// Gains d'un jeu (en neurones) avec les rapports définitifs. null = rapport encore attendu pour une combinaison gagnante.
export function evaluer(j, det) {
  const T = TYPES[j.t], arr = det.arrivee || [], raps = det.rapports || [];
  const np = det.partants.filter((p) => p.np).map((p) => p.n), ok = det.partants.filter((p) => !p.np).map((p) => p.n);
  const cle = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const rap = (nom) => { const r = raps.find((x) => cle(x.nom) === cle(nom)); return r ? Number(r.euros) || 0 : undefined; };
  // Rapport Multi : le PMU publie « Multi en N » ou « Mini Multi en N » (courses à petit champ) — les deux paient
  // le même jeu ; « Multi » sans nombre = Multi en 4. Sans ces alias, un Multi en 6 gagnant sur une course
  // « Mini Multi » restait introuvable et finissait remboursé au lieu d'être payé (Antoine, 24/12/2026).
  const rapMulti = (n, liste) => { const cles = ['multien' + n, 'minimultien' + n, 'multien' + n + 'chevaux', 'minimultien' + n + 'chevaux', 'multi' + n, 'minimulti' + n];
    if (n === 4) cles.push('multi', 'minimulti');
    const r = (liste || raps).find((x) => cles.includes(cle(x.nom))); return r ? Number(r.euros) || 0 : undefined; };
  if (T.ntt) {
    let rapsUse = raps;
    // Pick 5 joué sur la course du Quinté+ (30/12/2026, Bruno) : le PMU n'y publie pas de
    // rapports Pick 5, la ligne est payée aux rapports du Quinté+ de la course, ordre si
    // les 5 premiers sont dans l'ordre exact, désordre sinon. Sur la course du Pick 5,
    // les rapports Super Pick 5 publiés font foi, rien n'est ajouté.
    if (j.t === 'P5' && !raps.some((x) => /^Super Pick 5 (ordre|désordre)$/.test(String(x.nom || '')))) {
      const qo = rap('Quinté ordre'), qd = rap('Quinté désordre');
      if (qo !== undefined || qd !== undefined) {
        rapsUse = raps.slice();
        if (qo !== undefined) rapsUse.push({ nom: 'Super Pick 5 ordre', euros: qo });
        if (qd !== undefined) rapsUse.push({ nom: 'Super Pick 5 désordre', euros: qd });
      }
    }
    const g = NTT.gains(ticketNtt(j, ok), arr, rapsUse, ok.length, np, det.variantes);
    if (!g || g.attente) return null;
    return { gains: r2(g.gagne), detail: g.detail };
  }
  // Couplé ordre, Trio ordre, Multi
  const grp = (L, k) => { const o = []; const rec = (i, acc) => { if (acc.length === k) { o.push(acc.slice()); return; } for (let x = i; x < L.length; x++) rec(x + 1, [...acc, L[x]]); }; rec(0, []); return o; };
  let combos = j.t === 'MU' ? [j.chevaux] : (j.toutOrdre ? arrangements(j.chevaux, T.k) : [j.chevaux]);
  if (j.t === 'MU' && j.formule !== 'unitaire') {
    // Multi en k (k = j.en, 4 par défaut pour les anciens jeux) : combiné = tous les groupes de k chevaux ;
    // champ réduit/total = bases + chaque groupe de chevaux C qui complète à k. Chaque combinaison est un Multi en k.
    const en = j.en || 4;
    if (j.formule === 'combine') combos = grp(j.chevaux, en);
    else {
      const comp = j.formule === 'total' ? det.partants.map((p) => p.n).filter((n) => !j.bases.includes(n) && ok.includes(n)) : j.associes;
      combos = grp(comp, en - j.bases.length).map((g) => [...j.bases, ...g]);
    }
  }
  if ((j.t === 'CO' || j.t === 'TO') && j.formule !== 'unitaire') {
    // Couplé / Trio ordre en champ réduit ou total (18/12/2026) : bases à leur place (ou à toutes les places), les autres places
    // reçoivent les chevaux C (ou tous les autres partants) ; chaque combinaison doit sortir dans l'ordre exact
    const tousP = det.partants.map((p) => p.n).filter((n) => ok.includes(n));
    if (j.places) {
      const fixes = j.places.filter((v) => v !== 'X'), comp = j.formule === 'total' ? tousP.filter((n) => !fixes.includes(n)) : j.associes;
      const nX = j.places.length - fixes.length;
      combos = arrangements(comp, nX).map((a) => { let i = 0; return j.places.map((v) => (v === 'X' ? a[i++] : v)); });
    } else {
      const comp = j.formule === 'total' ? tousP.filter((n) => !j.bases.includes(n)) : j.associes;
      combos = grp(comp, T.k - j.bases.length).flatMap((g) => arrangements([...j.bases, ...g], T.k));
    }
  }
  let gains = 0; const detail = [];
  // dead-heat : les ordres d'arrivée possibles ; chaque combinaison est payée une fois, au rapport de sa combinaison
  const V = Array.isArray(det.variantes) && det.variantes.length > 1 ? det.variantes : [arr];
  for (const L0 of combos) {
    // Multi, non-partants (règle PMU) : chaque non-partant fait descendre la combinaison d'un cran
    // (en 6 → en 5 → en 4) ; en dessous de 4 chevaux restants, la combinaison est remboursée.
    // Couplé/Trio ordre : un non-partant rembourse la combinaison, comme avant.
    const nNp = L0.filter((n) => np.includes(n)).length;
    if (nNp && j.t !== 'MU') { gains += j.mise; detail.push(L0.join('-') + ' : remboursé (non-partant)'); continue; }
    const L = j.t === 'MU' ? L0.filter((n) => !np.includes(n)) : L0;
    if (j.t === 'MU' && L.length < 4) { gains += j.mise; detail.push(L0.join('-') + ' : remboursé (non-partant)'); continue; }
    const nom = j.t === 'MU' ? 'Multi en ' + L.length + (nNp ? ` (descendu de en ${L0.length}, non-partant)` : '') : T.nom;
    let r, touche = false;
    for (const v of V) {
      const ok = j.t === 'MU' ? v.length >= 4 && v.slice(0, 4).every((n) => L.includes(n)) : v.length >= T.k && L.every((n, i) => v[i] === n);
      if (!ok) continue;
      touche = true;
      const rv = j.t === 'MU' ? rapMulti(L.length, V.length > 1 ? rapportsVariante(raps, v) : raps)
        : V.length > 1 ? (() => { const x = rapportsVariante(raps, v).find((y) => cle(y.nom) === cle(nom)); return x ? Number(x.euros) || 0 : undefined; })() : rap(nom);
      if (rv !== undefined && (r === undefined || rv > r)) r = rv;
    }
    if (!touche) continue;
    if (r === undefined) return null;
    gains += r * j.mise; detail.push(`${nom} ${L.join('-')} : ${r2(r * j.mise).toFixed(2).replace('.', ',')} neurones`);
  }
  return { gains: r2(gains), detail };
}

// Règle les paris en attente dont la course est courue (quelques courses par appel). Course annulée : remboursement.
export async function regler(db, max = 4) {
  const auj = jourParis(), now = Date.now();
  const L = (await db.prepare(`SELECT jour, reunion, course, MIN(COALESCE(essai, 0)) AS e FROM bj_paris WHERE statut = 'attente' AND jour <= ? AND (heure IS NULL OR heure < ?)
    GROUP BY jour, reunion, course HAVING e < ? ORDER BY e LIMIT ?`).bind(auj, now, now - 90000, max).all()).results || [];
  for (const x of L) {
    await db.prepare("UPDATE bj_paris SET essai = ? WHERE jour = ? AND reunion = ? AND course = ? AND statut = 'attente'").bind(now, x.jour, x.reunion, x.course).run();
    try { await reglerCourse(db, x.jour, x.reunion, x.course); } catch (e) { /* on réessaiera */ }
  }
}
export async function reglerCourse(db, jour, R, Cn) {
  const p = await prog(db, jour);
  const b = courseBrute(p, R, Cn);
  const paris = (await db.prepare("SELECT * FROM bj_paris WHERE jour = ? AND reunion = ? AND course = ? AND statut = 'attente'").bind(jour, R, Cn).all()).results || [];
  if (!paris.length) return;
  const q = [];
  // course disparue du programme ou jamais courue la veille : annulée / reportée → remboursée
  const annulee = !b ? jour < jourParis() : (!arriveeDe(b.c).length && jour < jourParis());
  if (annulee) { for (const x of paris) q.push(...credit(db, x, x.total, 'rembourse', `Course annulée ou reportée : ${x.hippo || 'R' + R} C${Cn} remboursée`, ['Course annulée ou reportée : remboursé'])); }
  else {
    if (!b || !arriveeDe(b.c).length) return;
    const det = await detailCourse(db, pmuDate(jour), R, b.c);
    if ((!det.rapports || !det.rapports.length) && jour >= jourParis()) return;
    det.rapports = det.rapports || [];
    for (const x of paris) {
      const j = JSON.parse(x.jeu);
      let e = evaluer(j, det);
      // combinaison gagnante dont le PMU n'a jamais publié le rapport (paris internet des courses étrangères) :
      // jamais comptée perdante ; le lendemain, remboursée
      if (!e && jour < jourParis()) e = { gains: x.total, detail: ['Rapport jamais publié par le PMU : remboursé'] };
      if (!e) continue;
      const st = e.gains > 0 ? (e.gains === x.total && e.detail.every((d) => /rembours/i.test(d)) ? 'rembourse' : 'gagne') : 'perdu';
      q.push(...credit(db, x, e.gains, st, e.gains > 0 ? `${nomJeu(j)} ${x.hippo || 'R' + R} C${Cn} : ${st === 'rembourse' ? 'remboursé' : 'gagné'}` : '', e.detail));
    }
  }
  if (q.length) await db.batch(q);
}
// crédit du gain + statut du pari, dans la même opération, seulement si le pari était encore en attente (jamais deux fois)
function credit(db, x, gains, statut, texte, detail) {
  const g = r2(gains), L = [];
  if (g > 0) {
    L.push(db.prepare("INSERT INTO bj_mouv (user_id, type, montant, texte, pari_id) SELECT ?, 'gain', ?, ?, ? WHERE EXISTS (SELECT 1 FROM bj_paris WHERE id = ? AND statut = 'attente')").bind(x.user_id, g, texte, x.id, x.id));
    L.push(db.prepare("UPDATE bj_comptes SET capital = ROUND(capital + ?, 2) WHERE user_id = ? AND EXISTS (SELECT 1 FROM bj_paris WHERE id = ? AND statut = 'attente')").bind(g, x.user_id, x.id));
  }
  L.push(db.prepare("UPDATE bj_paris SET statut = ?, gains = ?, detail = ?, regle = datetime('now') WHERE id = ? AND statut = 'attente'").bind(statut, g, JSON.stringify(detail || []), x.id));
  return L;
}

// ---------- Synthèse des membres (cahier des charges, point 17) ----------
// Alimentée automatiquement par les paris de La Balançoire : aucune saisie en plus pour le membre.
// Synthèse « brute » : pour chaque course, chaque cheval compte le nombre de JOUEURS qui l'ont joué (un joueur = une voix,
// quel que soit le montant engagé : la qualité d'un choix ne dépend pas de la mise). À égalité, on départage par le nombre
// de joueurs qui en ont fait une base (base d'un réduit ou d'un total, ou cheval joué en simple).
// La synthèse « pondérée » par les résultats passés de chaque joueur viendra avec les statistiques.
// Synthèse « pondérée » : la voix de chaque joueur pèse selon ses résultats passés dans le jeu qu'il a joué (W = poids,
// calculés par _jeu_stats.js sur les paris réglés avant ce jour). Les deux synthèses sont gardées pour les comparer.
const FAM = { CG: 'CO', CP: 'CO', CO: 'CO', TO: 'TR' };
export async function syntheseJour(db, jour, W) {
  const rows = (await db.prepare("SELECT user_id, reunion, course, t, formule, jeu FROM bj_paris WHERE jour = ? AND statut != 'annule'").bind(jour).all()).results || [];
  const C = new Map();
  for (const x of rows) {
    let j = {}; try { j = JSON.parse(x.jeu); } catch (e) { continue; }
    const k = x.reunion + '-' + x.course;
    let c = C.get(k); if (!c) { c = { joueurs: new Set(), chevaux: new Map() }; C.set(k, c); }
    c.joueurs.add(x.user_id);
    const simple = TYPES[x.t] && TYPES[x.t].k === 1;
    const w = (W && W[x.user_id + '|' + (FAM[x.t] || x.t)]) || 1;
    const L = [...(j.chevaux || []), ...(j.bases || []), ...(j.associes || [])];
    const bases = new Set([...(j.bases || []), ...(simple ? (j.chevaux || []) : [])]);
    for (const n of new Set(L)) {
      let h = c.chevaux.get(n); if (!h) { h = { voix: new Map(), bases: new Set() }; c.chevaux.set(n, h); }
      h.voix.set(x.user_id, Math.max(h.voix.get(x.user_id) || 0, w)); if (bases.has(n)) h.bases.add(x.user_id);
    }
  }
  const out = {};
  for (const [k, c] of C) {
    const L = [...c.chevaux].map(([n, h]) => ({ n, voix: h.voix.size, bases: h.bases.size, score: Math.round([...h.voix.values()].reduce((s, v) => s + v, 0) * 100) / 100 }));
    out[k] = { joueurs: c.joueurs.size,
      top: L.slice().sort((a, b) => b.voix - a.voix || b.bases - a.bases || a.n - b.n).slice(0, 8),
      pond: L.slice().sort((a, b) => b.score - a.score || b.voix - a.voix || a.n - b.n).slice(0, 8) };
  }
  return out;
}

// Vue d'un pari (partagée jeu du joueur / administration)
export function vuePari(x) {
  let j = {}; try { j = JSON.parse(x.jeu); } catch (e) { j = {}; }
  let detail = []; try { detail = x.detail ? JSON.parse(x.detail) : []; } catch (e) { detail = []; }
  detail = detail.map((d) => String(d).replace(/ €/g, ' neurones'));
  return { id: x.id, jour: x.jour, r: x.reunion, c: x.course, hippo: x.hippo, heure: x.heure, t: x.t, nom: nomJeu(j) || x.t, formule: x.formule,
    ecrit: ecrire(j), nb: x.nb, mise: x.mise, total: x.total, statut: x.statut, gains: x.gains, detail, cree: x.cree,
    crediteGain: x.crediteGain == null ? null : r2(x.crediteGain),
    crediteRegul: x.crediteRegul == null ? null : r2(x.crediteRegul),
    credite: x.credite == null ? null : r2(x.credite),
    annulable: x.statut === 'attente' && !!x.heure && Date.now() < x.heure - CLOTURE };
}

// Bilan comptable d'un joueur (25/12/2026, Bruno) : calcul unique, réutilisé tel quel par
// l'onglet « Mon bilan » du joueur ET par la vue administrateur d'un joueur (admin-membres),
// pour que Bruno voie exactement les mêmes chiffres que le joueur. per = 'jour'|'mois'|'tout'.
export async function bilanJoueur(db, uid, per) {
  // Bilan comptable du joueur (25/12/2026, Bruno) : tout vient de bj_mouv et bj_paris, aucun chiffre inventé.
  // GET ?bilan=jour|mois|annee|anneePrecedente|tout
  // Comptabilité par paris de la période : mises des paris du jour/du mois, gains et régularisations
  // réellement perçus sur ces paris (correction comprise). Les régularisations sans pari sont comptées
  // à leur date, sur leur propre ligne, pour que le total des stats retombe sur les totaux du bilan.
  per = ['jour', 'mois', 'moisPrecedent', 'annee', 'anneePrecedente', 'tout'].includes(per) ? per : 'annee';
    const auj = jourParis();
    // 31/12/2026 (Bruno) : bilan annuel clôturé au 31 décembre, nouveau bilan à zéro au 1er janvier.
    // Le solde et la banque sont conservés ; correction du 01/01/2027 : la dette
    // Picsou d'avant 2027 est effacée, un prêt pris en 2027 reste dû. Historique gardé.
    const an = +auj.slice(0, 4);
    const moisPrec = new Date(Date.UTC(an, +auj.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
    const debut = per === 'jour' ? auj : per === 'mois' ? auj.slice(0, 8) + '01' : per === 'moisPrecedent' ? moisPrec + '-01' : per === 'annee' ? an + '-01-01' : per === 'anneePrecedente' ? (an - 1) + '-01-01' : '0000-01-01';
    const fin = per === 'jour' ? jourParis(1)
      : per === 'moisPrecedent' ? auj.slice(0, 8) + '01'
      : per === 'mois' ? (auj.slice(5, 7) === '12' ? (an + 1) + '-01-01' : auj.slice(0, 5) + String(+auj.slice(5, 7) + 1).padStart(2, '0') + '-01')
      : per === 'annee' ? (an + 1) + '-01-01' : per === 'anneePrecedente' ? an + '-01-01'
      : '9999-12-31';
    const mouv = (await db.prepare(`SELECT m.id, m.quand, m.type, m.montant, m.texte, m.pari_id,
        p.jour AS pjour, p.reunion, p.course, p.hippo, p.t, p.statut, p.total AS pmise, p.gains AS pgains, p.jeu
      FROM bj_mouv m LEFT JOIN bj_paris p ON p.id = m.pari_id
      WHERE m.user_id = ? AND substr(m.quand, 1, 10) >= ? AND substr(m.quand, 1, 10) < ? ORDER BY m.id DESC LIMIT 500`).bind(uid, debut, fin).all()).results || [];
    // Tous les paris de la période (sans limite) pour les totaux et les stats par type de jeu.
    const tousParis = (await db.prepare(`SELECT p.t, p.formule, p.jeu, p.statut, p.total,
        COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type = 'gain'), 0) AS crediteGain,
        COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type IN ('ajustement', 'correction')), 0) AS crediteRegul
      FROM bj_paris p WHERE p.user_id = ? AND p.jour >= ? AND p.jour < ? AND p.statut != 'annule'`).bind(uid, debut, fin).all()).results || [];
    const sansPari = await db.prepare(`SELECT COALESCE(SUM(CASE WHEN type IN ('ajustement', 'correction') AND pari_id IS NULL THEN montant ELSE 0 END), 0) AS regul,
        COALESCE(SUM(CASE WHEN type = 'pret' THEN montant ELSE 0 END), 0) AS prets,
        COALESCE(SUM(CASE WHEN type = 'remboursement' THEN -montant ELSE 0 END), 0) AS remboursePicsou,
        COALESCE(SUM(CASE WHEN type = 'effacement' THEN montant ELSE 0 END), 0) AS dettesEffacees,
        COALESCE(SUM(CASE WHEN type IN ('banque', 'retrait') THEN -montant ELSE 0 END), 0) AS banqueNet
      FROM bj_mouv WHERE user_id = ? AND substr(quand, 1, 10) >= ? AND substr(quand, 1, 10) < ?
        AND (type IN ('pret', 'remboursement', 'effacement', 'banque', 'retrait')
          OR (type IN ('ajustement', 'correction') AND pari_id IS NULL))`).bind(uid, debut, fin).first();
    const T = { mise: 0, gains: 0, rembourse: 0, prets: r2(sansPari && sansPari.prets),
      remboursePicsou: r2(sansPari && sansPari.remboursePicsou),
      dettesEffacees: r2(sansPari && sansPari.dettesEffacees), regularisations: r2(sansPari && sansPari.regul),
      banqueNet: r2(sansPari && sansPari.banqueNet), annulations: 0 };
    const parType = {};
    const ligneType = (cle, nom) => parType[cle] || (parType[cle] = { cle, nom, paris: 0, gagnants: 0, regles: 0, mise: 0, percu: 0 });
    for (const x of tousParis) {
      let j = {}; try { j = JSON.parse(x.jeu); } catch (e) { j = {}; }
      let cle = x.t, nom = (TYPES[x.t] || {}).nom || x.t;
      if (x.t === 'MU') { // Multi détaillé en 4/5/6/7, toutes formules confondues
        const en = [4, 5, 6, 7].includes(+j.en) ? +j.en : (x.formule === 'unitaire' && (j.chevaux || []).length >= 4 && (j.chevaux || []).length <= 7 ? j.chevaux.length : 4);
        cle = 'MU' + en; nom = 'Multi en ' + en;
      }
      const L = ligneType(cle, nom);
      const mise = r2(x.total), percu = r2(r2(x.crediteGain) + r2(x.crediteRegul));
      L.paris++; L.mise = r2(L.mise + mise); L.percu = r2(L.percu + percu);
      if (x.statut === 'gagne' || r2(x.crediteRegul) > 0) L.gagnants++;
      if (x.statut === 'gagne' || x.statut === 'perdu' || r2(x.crediteRegul) > 0) L.regles++;
      T.mise = r2(T.mise + mise);
      if (x.statut === 'rembourse') T.rembourse = r2(T.rembourse + r2(x.crediteGain));
      else T.gains = r2(T.gains + r2(x.crediteGain));
      T.regularisations = r2(T.regularisations + r2(x.crediteRegul));
    }
    if (r2(sansPari && sansPari.regul) !== 0) {
      const L = ligneType('REGUL', 'Régularisations sans pari');
      L.percu = r2(sansPari.regul);
    }
    const finirLigne = (L) => ({ ...L, net: r2(L.percu - L.mise),
      reussite: L.regles ? r2(L.gagnants / L.regles * 100) : null,
      rendement: L.mise ? r2(L.percu / L.mise * 100) : null });
    const statsTypes = Object.values(parType).map(finirLigne)
      .sort((a, b) => (b.mise - a.mise) || a.nom.localeCompare(b.nom, 'fr'));
    T.resultatNet = r2(T.gains + T.rembourse + T.regularisations - T.mise);
    const totauxStats = finirLigne({ cle: 'TOTAL', nom: 'TOTAL',
      paris: statsTypes.reduce((s, x) => s + x.paris, 0),
      gagnants: statsTypes.reduce((s, x) => s + x.gagnants, 0),
      regles: statsTypes.reduce((s, x) => s + x.regles, 0),
      mise: T.mise, percu: r2(T.gains + T.rembourse + T.regularisations) });
    const paris = (await db.prepare(`SELECT p.*,
        COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type = 'gain'), 0) AS crediteGain,
        COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type IN ('ajustement', 'correction')), 0) AS crediteRegul,
        COALESCE((SELECT SUM(montant) FROM bj_mouv WHERE pari_id = p.id AND type IN ('gain', 'ajustement', 'correction')), 0) AS credite
      FROM bj_paris p WHERE p.user_id = ? AND p.jour >= ? AND p.jour < ? AND p.statut != 'annule' ORDER BY p.jour DESC, p.id DESC LIMIT 300`).bind(uid, debut, fin).all()).results || [];
    const cpt = await compte(db, uid);
    return { periode: per, debut, fin, compte: cpt,
      solde: { capital: cpt.capital, banque: cpt.banque, dette: cpt.dette, engages: cpt.engages,
        net: r2(cpt.capital + cpt.banque + cpt.engages - cpt.dette) },
      totaux: T, statsTypes, totauxStats, nbMouvements: mouv.length, tronque: mouv.length >= 500,
      parisTronque: paris.length >= 300,
      mouvements: mouv.map((m) => { let nom = null; try { nom = m.jeu ? nomJeu(JSON.parse(m.jeu)) : null; } catch (e) { nom = m.t; }
        return { id: m.id, quand: m.quand, type: m.type, montant: r2(m.montant), texte: m.texte,
          pari: m.pari_id ? { id: m.pari_id, jour: m.pjour, r: m.reunion, c: m.course, hippo: m.hippo, nom: nom || m.t, statut: m.statut, mise: r2(m.pmise), gains: m.pgains == null ? null : r2(m.pgains) } : null }; }),
      paris: paris.map((x) => vuePari(x)) };
}
