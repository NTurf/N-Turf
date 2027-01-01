// TICKET TEST DE BRUNO (25/12/2026) — un seul ticket, règle gelée 100 courses, bilan public transparent.
// Né de l'audit du fichier Excel Quinté de Bruno : le signal existe, le blocage venait de la fabrication
// du ticket (trop de lignes, trop de jeux en parallèle, mises qui explosent).
// Règle gelée : Multi en 4 combiné, 6 premiers du classement commun du fichier (TCR + ALGO + PERSO +
// tableau lignes A-D, déjà publiés chaque jour sur le site avec le Quinté), Flexi 25 % :
// 15 combinaisons × 0,75 € = 11,25 € par course, à titre d'étude, aucun argent réel engagé par le site.
// Le ticket du jour est figé en base à sa première consultation avant le départ (jamais après, jamais
// modifié ensuite), puis réglé automatiquement avec les rapports officiels PMU, comme La Balançoire
// (même moteur evaluer() : Mini Multi reconnu, non-partants faisant descendre la combinaison d'un cran).
// Deuxième approche de Bruno (25/12/2026) : la MÊME sélection gelée est aussi comptabilisée en Tiercé
// combiné (20 combinaisons), en Flexi 50 % comme le prévoit La Balançoire pour le tiercé (le Flexi 25 %
// n'y existe pas) : 20 × 0,50 € = 10,00 € par course, bilan séparé du Multi, jamais mélangé.
// Le moteur paie le rapport « Tiercé ordre » si la combinaison exacte est dans l'ordre, sinon le désordre,
// comme un vrai ticket combiné ; les non-partants suivent le règlement PMU du moteur des tickets.
// Troisième approche demandée à Bruno (25/12/2026) : le 2 sur 4 en 3 chevaux, les 3 premiers du même
// classement commun gelé, 3 combinaisons à 3 €, Flexi 50 % comme le prévoit La Balançoire pour le 2 sur 4
// (ticket de plusieurs combinaisons) : 3 × 1,50 € = 4,50 € par course, bilan séparé. Dans l'archive Excel,
// aucun rapport 2 sur 4 n'est archivé : seule la touche est mesurée (130/264, 49,2 % au classement commun),
// le rendement se mesurera en vrai pendant le test, sans promesse.
import { lireContenu, ecrireContenu } from './_auth.js';
import { detailCourse } from './_pmu.js';
import { prog, courseBrute, evaluer, jourParis } from './_jeu.js';
import { calculerQuinteTelephone } from './_quinte_calcul.js';
import { enrichirQuinte } from './_quinte.js';

export const TEST_DEBUT = '2026-12-26'; // premier Quinté testé : le lendemain de la publication, rien de rétroactif
export const TEST_COURSES = 100;
export const TEST_COUT = 11.25; // Multi : 15 combinaisons × 0,75 € (Flexi 25 %)
export const TEST_COUT_TIERCE = 10; // Tiercé : 20 combinaisons × 0,50 € (Flexi 50 %)
export const TEST_COUT_DQ = 4.5; // 2 sur 4 en 3 chevaux : 3 combinaisons × 1,50 € (Flexi 50 %)
const MISE_COMB = 0.75;
const MISE_COMB_TIERCE = 0.5;
const MISE_COMB_DQ = 1.5;
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

// Classement commun du fichier N-Turf (TCR 8 + ALGO 8 + PERSO 8 + tableau LA-LD) :
// plus de sources d'abord, puis meilleur rang moyen. Même calcul que le suivi privé du banc.
// Cohérence des données Quinté avec la course du jour (01/01/2027, Bruno :
// ticket figé le 31/12 à 15h54 depuis les données du Quinté du 02/01, 18
// partants, filtrées sur les 16 partants du 01/01 : sélection d'outsiders
// 15-10-12-8-13-16, cheval du Quinté 15). On ne fige plus rien si la
// synthèse, le Perso, les lignes ou les approches citent un numéro absent
// des partants du jour, ou si le nombre de partants ne correspond pas.
export function quinteCoherent(q, ok, nbPartants) {
  if (!q) return false;
  if (q.partants && +q.partants !== nbPartants) return false;
  const cites = [...(q.synthese || []), ...(q.perso || []),
    ...['A', 'B', 'C', 'D'].flatMap((k) => (q.lignes && q.lignes[k]) || []),
    ...Object.values(q.approches || {}).flatMap((a) => (a && a.selection) || [])];
  return cites.every((n) => !(+n > 0) || ok.has(+n));
}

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

// Quinté d'un jour donné, avec bascule automatique le matin (29/12/2026, Bruno :
// ticket du jour et cheval du Quinté absents alors que le Quinté était en ligne).
// La journée préparée la veille et mise en attente devient la journée publiée dès
// le premier passage du jour, sans geste en plus, comme le course par course.
// Cas du 29/12 : le Quinté du jour avait été publié la veille après la course,
// mais avec la date de la veille dans le fichier ; il est reconnu seulement s'il
// correspond exactement à la course Quinté+ du jour (même nombre de partants,
// cotes pour exactement ces partants, synthèse et classement dans les partants)
// et s'il a été mis en ligne après le départ de la veille. Sa date est alors
// réparée et il est rangé sous sa vraie date ; l'archive de la veille ne bouge pas.
// Secours Quinté du 31/12/2026 (30/12 au soir, Bruno très fatigué) : entrées
// reconstruites en interne depuis les pages qu'il a envoyées, calcul du site
// identique au fichier, synthèse N-TURF seulement en public. Préparé en
// attente seulement si aucune attente du jour n'existe : le fichier de Bruno,
// dès qu'il le pose, passe toujours devant et n'est jamais écrasé.
const QUINTE_SECOURS = {
  '2026-12-31': { discipline: 'Trot', partants: 15,
    A: [9, 9, 14, 12, 5, 4, 8, 8], B: [5, 5, 6, 10, 15, 10, 14, 15],
    C: [10, 9, 10, 9, 10, 9, 10, 9], D: [8, 8, 3, 6, 6, 4, 13, 12],
    pondere: [9, 10, 14, 5, 12, 6, 4, 3],
    // 30/12/2026 20:25 : condensation Perso lue dans le fichier envoyé par
    // Bruno, lecture seule, macros non exécutées, fichier jamais réécrit.
    perso: [9, 8, 10, 14, 12, 5, 4, 3],
    synthese: [9, 10, 14, 12, 5, 8, 4, 6],
    cotes: [[1,100],[2,70],[3,24],[4,12],[5,11],[6,13],[7,60],[8,17],[9,4],[10,5],[11,80],[12,10],[13,50],[14,4.5],[15,28]]
      .map(([n, cote]) => ({ n, cote })), cotesMidi: [] },
};
export async function preparerQuinteSecours(db, iso) {
  const entree = QUINTE_SECOURS[iso];
  if (!entree) return null;
  const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : null);
  const attente = await lireContenu(db, 'quinte_attente');
  // Un dépôt de Bruno passe toujours devant : on ne remplace que le
  // secours automatique, quand son Perso ou sa synthèse ont été complétés
  // depuis son fichier lu en lecture seule.
  const aCompleter = (x) => x && isoDe(x.date) === iso && x.secours
    && (JSON.stringify(x.perso || []) !== JSON.stringify(entree.perso || [])
      || JSON.stringify(x.synthese || []) !== JSON.stringify(entree.synthese || []));
  if (attente && isoDe(attente.date) === iso && !aCompleter(attente)) return attente;
  const date = await lireContenu(db, 'quinte-' + iso);
  if (date && isoDe(date.date) === iso && !aCompleter(date)) return date;
  const courant = await lireContenu(db, 'quinte');
  if (courant && isoDe(courant.date) === iso && !aCompleter(courant)) return courant;
  const d = calculerQuinteTelephone({ date: iso, ...entree });
  if (entree.synthese && entree.synthese.length) d.synthese = entree.synthese;
  d.secours = true;
  try { await enrichirQuinte(db, d); } catch (e) { /* synthèse déjà calculée, enrichissement au prochain passage */ }
  await ecrireContenu(db, 'quinte_attente', d);
  // Complétion du secours déjà rangé sous sa date ou en courant : même
  // contenu complété aux mêmes endroits, sinon demain matin l'ancienne
  // copie sans Perso repasserait devant l'attente complétée.
  if (aCompleter(date)) await ecrireContenu(db, 'quinte-' + iso, d);
  if (aCompleter(courant)) await ecrireContenu(db, 'quinte', d);
  return d;
}

export async function quintePourJour(db, iso) {
  try { await preparerQuinteSecours(db, iso); } catch (e) { /* secours seulement, jamais bloquant */ }
  const frDe = (x) => x.split('-').reverse().join('/');
  const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : null);
  // 29/12/2026 (Bruno) : le Quinté du jour déposé avec la date de la veille
  // dans le fichier réécrivait la page avec l'arrivée et le tableau d'hier,
  // alors que la copie datée du jour existait déjà et court-circuitait la
  // réparation. On répare donc d'abord le Quinté courant mal daté, avant
  // de regarder la copie datée : contenu du jour, sans arrivée ni rapports
  // (sinon c'est vraiment la journée d'hier), déposé la veille après midi
  // ou le jour même, et correspondant exactement à la course du jour.
  const courant0 = await lireContenu(db, 'quinte');
  const veille0 = new Date(Date.parse(iso + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  if (iso === jourParis() && courant0 && isoDe(courant0.date) === veille0
      && !(courant0.arrivee || []).length
      && !Object.values(courant0.rapports || {}).some((v) => v !== null && v !== '')) {
    const repare0 = await reparerDateQuinte(db, iso, courant0, veille0, frDe);
    if (repare0) return repare0;
  }
  const date = await lireContenu(db, 'quinte-' + iso);
  if (date && isoDe(date.date) === iso) {
    // La page lit le Quinté courant : il doit porter la même date que la
    // copie du jour, sinon elle affiche hier (arrivée, cotes, noms).
    if (iso === jourParis() && (!courant0 || isoDe(courant0.date) !== iso)) {
      await ecrireContenu(db, 'quinte', date);
    }
    return date;
  }
  const attente = await lireContenu(db, 'quinte_attente');
  if (attente && isoDe(attente.date) === iso) {
    if (iso <= jourParis()) {
      await ecrireContenu(db, 'quinte', attente);
      await ecrireContenu(db, 'quinte-' + iso, attente);
      await db.prepare('DELETE FROM contenu WHERE cle = ?').bind('quinte_attente').run();
    }
    return attente;
  }
  const courant = courant0;
  if (!courant) return null;
  if (isoDe(courant.date) === iso) { await ecrireContenu(db, 'quinte-' + iso, courant); return courant; }
  const veille = veille0;
  if (iso !== jourParis() || isoDe(courant.date) !== veille) return null;
  return reparerDateQuinte(db, iso, courant, veille, frDe);
}

// Reconnaît un Quinté de DEMAIN déposé avec la date du jour (ou de la veille)
// encore dans la case B1 du fichier (29/12/2026 au soir, Bruno : fichier mis à
// jour, la page montrait toujours le Quinté du jour déjà couru). Reconnaissance
// stricte seulement : même nombre de partants que la course Quinté+ de demain,
// synthèse complète et lignes A-D dans les partants de demain, et contenu
// différent de la journée en ligne (ou nombre de partants différent de celui
// du jour, ou Quinté du jour déjà parti). Sinon null : on ne devine jamais.
export async function reconnaitreQuinteDemain(db, d) {
  try {
    const auj = jourParis(), demain = jourParis(1);
    const isoDe = (x) => (/^\d{2}\/\d{2}\/\d{4}$/.test(x || '') ? x.split('/').reverse().join('-') : null);
    const isoD = isoDe(d && d.date);
    if (!d || !isoD || isoD > auj) return null;
    const synthese = Array.isArray(d.synthese) ? d.synthese.map(Number) : [];
    if (synthese.length < 5 || new Set(synthese).size !== synthese.length) return null;
    const cibleDe = async (iso) => {
      const p = await prog(db, iso);
      for (const re of (p && p.programme && p.programme.reunions) || []) for (const c of re.courses || [])
        if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) return { re, c };
      return null;
    };
    const cible = await cibleDe(demain);
    if (!cible) return null;
    const det = await detailCourse(db, pmuDate(demain), cible.re.numOfficiel, cible.c);
    const partants = (det.partants || []).filter((x) => !x.np);
    const ok = new Set(partants.map((x) => x.n));
    if (!partants.length) return null;
    if (!synthese.every((n) => ok.has(n))) return null;
    for (const k of ['A', 'B', 'C', 'D'])
      for (const n of ((d.lignes && d.lignes[k]) || [])) if (+n > 0 && !ok.has(+n)) return null;
    // 29/12/2026 au soir (Bruno) : Deauville déposé, rien ne bougeait. La
    // case partants du fichier ou ses cotes de la veille ne doivent plus
    // faire rejeter un contenu de demain par ailleurs certain : les cotes
    // sont refaites par l'enrichissement, et le nombre de partants est
    // corrigé ci-dessous d'après le programme de demain.
    const courant = await lireContenu(db, 'quinte');
    const memeQueJour = courant && isoDe(courant.date) === auj
      && JSON.stringify(courant.synthese || []) === JSON.stringify(synthese)
      && JSON.stringify(courant.perso || []) === JSON.stringify(d.perso || []);
    if (memeQueJour) return null;
    const cibleJour = await cibleDe(auj);
    const jourParti = !!(cibleJour && cibleJour.c.heureDepart && Date.now() > cibleJour.c.heureDepart + 30 * 60000);
    const nbJour = courant && isoDe(courant.date) === auj ? +courant.partants : null;
    const cites = [...synthese, ...(Array.isArray(d.perso) ? d.perso.map(Number) : []),
      ...['A', 'B', 'C', 'D'].flatMap((k) => ((d.lignes && d.lignes[k]) || []).map(Number))].filter((n) => n > 0);
    const maxCite = cites.length ? Math.max(...cites) : 0;
    const estTrot = (x) => /TROT|ATTELE|MONTE/.test(String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase());
    const demainTrot = estTrot(det.discipline || cible.c.discipline);
    const disciplinePreuve = !!(d.discipline && courant && courant.discipline
      && estTrot(d.discipline) === demainTrot && estTrot(courant.discipline) !== demainTrot);
    const preuveForte = (+d.partants === partants.length && nbJour && nbJour !== partants.length)
      || (nbJour && maxCite > nbJour) || disciplinePreuve;
    const preuve = preuveForte || +d.partants === partants.length
      || (Array.isArray(d.cotes) && d.cotes.length === partants.length);
    if (!preuve || (!jourParti && !preuveForte)) return null;
    return { ...d, date: demain.split('-').reverse().join('/'), partants: partants.length };
  } catch (e) { return null; }
}

// Quinté à AFFICHER (29/12/2026 au soir, Bruno : « le site doit afficher le
// quinté de demain »). Le Quinté de demain déposé le soir reste en attente
// pour la bascule du matin, mais dès que celui du jour est couru, c'est
// celui de demain que les pages montrent. Affichage seulement : rien n'est
// promu en base, le concours et les règlements du jour ne bougent pas, et
// la bascule du matin reste seule à publier la journée.
export async function quinteAAfficher(db) {
  const auj = jourParis();
  const demain = jourParis(1);
  try { await preparerQuinteSecours(db, demain); } catch (e) { /* secours seulement, jamais bloquant */ }
  const courant = await lireContenu(db, 'quinte');
  const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : null);
  const isoQ = courant && isoDe(courant.date);
  if (isoQ && isoQ > auj) return courant; // déjà celui de demain en ligne
  let attente = await lireContenu(db, 'quinte_attente');
  // Attente déposée avec la date du jour encore dans le fichier : si son
  // contenu est bien celui de demain, on l'affiche sous sa vraie date.
  if (attente && isoDe(attente.date) !== demain) attente = await reconnaitreQuinteDemain(db, attente);
  if (!attente || isoDe(attente.date) !== demain || !(attente.synthese || []).length) return courant;
  if (!courant || (isoQ && isoQ < auj)) return attente; // rien de valable aujourd'hui
  if ((courant.arrivee || []).length >= 5) return attente; // arrivée du jour connue
  try {
    const p = await prog(db, auj);
    for (const re of (p && p.programme && p.programme.reunions) || []) for (const c of re.courses || [])
      if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) {
        const arriveeProg = Array.isArray(c.ordreArrivee)
          ? c.ordreArrivee.flatMap((x) => (Array.isArray(x) ? x : [x])).filter((n) => +n > 0) : [];
        if (arriveeProg.length >= 5) return attente;
        if (c.heureDepart) return Date.now() > c.heureDepart + 45 * 60000 ? attente : courant;
      }
  } catch (e) { /* programme illisible : repli sur l'heure du soir ci-dessous */ }
  // 30/12/2026 au soir (Bruno) : celui d'aujourd'hui ayant déjà couru, on
  // bascule de suite ce soir sur celui de demain, sans attendre 20 h ni le
  // matin. Repli seulement, quand ni l'arrivée ni le programme n'ont pu
  // le dire : à partir de 19 h, c'est demain qui s'affiche.
  const heureParis = Number(new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', hour12: false }));
  return heureParis >= 19 ? attente : courant;
}

// Répare la date d'un Quinté courant daté de la veille seulement s'il
// correspond exactement à la course Quinté+ du jour (même nombre de
// partants, cotes pour exactement ces partants, synthèse et classement
// dans les partants), déposé après le départ de la veille, avant celui
// du jour. L'archive de la veille ne bouge pas.
async function reparerDateQuinte(db, iso, courant, veille, frDe) {
  const maj = Date.parse(String(courant.maj || '').replace(' ', 'T') + 'Z');
  if (!(maj >= Date.parse(veille + 'T12:00:00Z'))) return null;
  try {
    const p = await prog(db, iso);
    let cible = null;
    for (const re of (p && p.programme && p.programme.reunions) || []) for (const c of re.courses || [])
      if ((c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS')) cible = { re, c };
    if (!cible || !cible.c.heureDepart || Date.now() > cible.c.heureDepart - 5 * 60000) return null;
    const det = await detailCourse(db, pmuDate(iso), cible.re.numOfficiel, cible.c);
    const partants = (det.partants || []).filter((x) => !x.np);
    const ok = new Set(partants.map((x) => x.n));
    const cotes = Array.isArray(courant.cotes) ? courant.cotes : [];
    const synthese = Array.isArray(courant.synthese) ? courant.synthese.map(Number) : [];
    if (courant.partants !== partants.length || cotes.length !== partants.length
      || !cotes.every((x) => ok.has(+x.n))
      || synthese.length < 8 || new Set(synthese).size !== synthese.length
      || !synthese.every((n) => ok.has(n))
      || classementCommun(courant).filter((n) => ok.has(n)).length < 6) return null;
    const repare = { ...courant, date: frDe(iso) };
    await ecrireContenu(db, 'quinte', repare);
    await ecrireContenu(db, 'quinte-' + iso, repare);
    return repare;
  } catch (e) { return null; }
}

let pret = false;
export async function initTicketTest(db) {
  if (pret) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS td_ticket_test (date TEXT PRIMARY KEY, r INTEGER, c INTEGER,
    hippodrome TEXT, course TEXT, heure INTEGER, chevaux TEXT, noms TEXT, cout REAL NOT NULL DEFAULT 11.25,
    statut TEXT NOT NULL DEFAULT 'attente', arrivee TEXT, gain REAL, detail TEXT,
    cree TEXT NOT NULL DEFAULT (datetime('now')), regle TEXT)`).run();
  // Colonnes tiercé ajoutées après coup (25/12/2026) : la table peut déjà exister en production.
  const cols = ((await db.prepare('PRAGMA table_info(td_ticket_test)').all()).results || []).map((x) => x.name);
  for (const [nom, def] of [['ti_cout', 'REAL NOT NULL DEFAULT 10'], ['ti_statut', "TEXT NOT NULL DEFAULT 'attente'"], ['ti_gain', 'REAL'], ['ti_detail', 'TEXT'],
    ['dq_cout', 'REAL NOT NULL DEFAULT 4.5'], ['dq_statut', "TEXT NOT NULL DEFAULT 'attente'"], ['dq_gain', 'REAL'], ['dq_detail', 'TEXT'],
    ['correction', 'TEXT']])
    if (!cols.includes(nom)) await db.prepare(`ALTER TABLE td_ticket_test ADD COLUMN ${nom} ${def}`).run();
  pret = true;
}

// Chaque approche sert SA sélection (numéros + noms) : Multi et Tiercé leurs 6 chevaux,
// 2 sur 4 ses 3 chevaux (les 3 premiers), pour que la page les affiche sans les deviner.
const ligne = (x) => {
  if (!x) return null;
  const chevaux = JSON.parse(x.chevaux || '[]'), noms = JSON.parse(x.noms || '{}');
  const nomsDe = (L) => Object.fromEntries(L.filter((n) => noms[n]).map((n) => [n, noms[n]]));
  return { date: x.date, r: x.r, c: x.c, hippodrome: x.hippodrome, course: x.course, heure: x.heure,
    chevaux, noms, cout: x.cout, statut: x.statut,
    arrivee: x.arrivee ? JSON.parse(x.arrivee) : [], gain: x.gain, detail: x.detail ? JSON.parse(x.detail) : [], cree: x.cree,
    correction: x.correction || null,
    multi: { chevaux, noms: nomsDe(chevaux), cout: x.cout, statut: x.statut, gain: x.gain,
      detail: x.detail ? JSON.parse(x.detail) : [] },
    tierce: { chevaux, noms: nomsDe(chevaux), cout: x.ti_cout != null ? x.ti_cout : TEST_COUT_TIERCE, statut: x.ti_statut || x.statut, gain: x.ti_gain,
      detail: x.ti_detail ? JSON.parse(x.ti_detail) : [] },
    deuxSurQuatre: { chevaux: chevaux.slice(0, 3), noms: nomsDe(chevaux.slice(0, 3)),
      cout: x.dq_cout != null ? x.dq_cout : TEST_COUT_DQ, statut: x.dq_statut || x.statut, gain: x.dq_gain,
      detail: x.dq_detail ? JSON.parse(x.dq_detail) : [] } };
};

// Fige le ticket d'un jour (aujourd'hui ou demain, avant le départ, Quinté publié par Bruno comme d'habitude).
// Aucun geste en plus pour Bruno : la sélection vient du classement commun déjà publié avec son Quinté.
async function figer(db, iso) {
  if (iso < TEST_DEBUT) return;
  const deja = await db.prepare('SELECT * FROM td_ticket_test WHERE date = ?').bind(iso).first();
  // Correction tracée du 01/01/2027 seulement : ticket figé le 31/12 depuis
  // les données du Quinté du 02/01 (sélection 15-10-12-8-13-16). Avant le
  // départ, on le régénère depuis les données du jour, règle gelée inchangée.
  const aCorriger = deja && iso === '2027-01-01' && deja.statut === 'attente' && !deja.correction
    && deja.chevaux === JSON.stringify([15, 10, 12, 8, 13, 16]);
  if (deja && !aCorriger) return;
  if (!deja) {
    const n = await db.prepare("SELECT COUNT(*) AS n FROM td_ticket_test WHERE statut != 'abandon'").first();
    if (n && n.n >= TEST_COURSES) return; // les 100 courses sont jouées : le test est terminé, on ne prolonge pas en douce
  }
  const q = await quintePourJour(db, iso);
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
  if (!quinteCoherent(q, ok, partants.length)) return; // données d'un autre jour : on attend les bonnes, rien n'est figé
  const chevaux = classementCommun(q).filter((h) => ok.has(h)).slice(0, 6);
  if (aCorriger) {
    if (chevaux.length < 6 || JSON.stringify(chevaux) === deja.chevaux) return;
    const noms = {}; partants.forEach((x) => { noms[x.n] = x.nom; });
    await db.prepare(`UPDATE td_ticket_test SET chevaux = ?, noms = ?, correction = ?
      WHERE date = ? AND statut = 'attente' AND correction IS NULL`)
      .bind(JSON.stringify(chevaux), JSON.stringify(noms),
        'Sélection régénérée avant le départ le 01/01/2027 : figée le 31/12 depuis les données du Quinté du 02/01 (18 partants), règle du test inchangée.',
        iso).run();
    return;
  }
  const noms = {}; partants.forEach((x) => { noms[x.n] = x.nom; });
  const hippo = (re.hippodrome && (re.hippodrome.libelleCourt || re.hippodrome.libelleLong)) || '';
  if (chevaux.length < 6) { // sélection ambiguë : course abandonnée, écrite noir sur blanc, pas comptée dans les 100
    const abandon = JSON.stringify(['Course abandonnée : moins de 6 chevaux distincts partants dans le classement commun.']);
    await db.prepare(`INSERT OR IGNORE INTO td_ticket_test (date, r, c, hippodrome, course, heure, chevaux, noms, cout, statut, detail, ti_cout, ti_statut, ti_detail, dq_cout, dq_statut, dq_detail)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'abandon', ?, 0, 'abandon', ?, 0, 'abandon', ?)`)
      .bind(iso, re.numOfficiel, c.numOrdre, hippo, c.libelle || '', c.heureDepart, JSON.stringify(chevaux), JSON.stringify(noms),
        abandon, abandon, abandon).run();
    return;
  }
  await db.prepare(`INSERT OR IGNORE INTO td_ticket_test (date, r, c, hippodrome, course, heure, chevaux, noms, cout, statut, ti_cout, ti_statut, dq_cout, dq_statut)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'attente', ?, 'attente', ?, 'attente')`)
    .bind(iso, re.numOfficiel, c.numOrdre, hippo, c.libelle || '', c.heureDepart, JSON.stringify(chevaux), JSON.stringify(noms), TEST_COUT, TEST_COUT_TIERCE, TEST_COUT_DQ).run();
}

// Règle les tickets en attente dont la course est courue, aux rapports officiels. Anti-double : la mise à
// jour ne touche que les lignes encore « attente », un ticket ne peut jamais être compté deux fois.
async function regler(db) {
  const auj = jourParis();
  const L = (await db.prepare("SELECT * FROM td_ticket_test WHERE (statut = 'attente' OR ti_statut = 'attente' OR dq_statut = 'attente') AND date <= ? ORDER BY date LIMIT 10").bind(auj).all()).results || [];
  for (const x of L) {
    try {
      const p = await prog(db, x.date);
      const b = courseBrute(p, x.r, x.c);
      const arrivee = b && Array.isArray(b.c.ordreArrivee) ? b.c.ordreArrivee.flat() : [];
      const chevaux = JSON.parse(x.chevaux || '[]');
      const tiCout = x.ti_cout != null ? x.ti_cout : TEST_COUT_TIERCE;
      const dqCout = x.dq_cout != null ? x.dq_cout : TEST_COUT_DQ;
      if (!b || !arrivee.length) {
        if (x.date < auj) {
          const d = JSON.stringify(['Course annulée ou reportée : ticket remboursé.']);
          if (x.statut === 'attente') await db.prepare("UPDATE td_ticket_test SET statut = 'rembourse', gain = cout, detail = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'").bind(d, x.date).run();
          if ((x.ti_statut || 'attente') === 'attente') await db.prepare("UPDATE td_ticket_test SET ti_statut = 'rembourse', ti_gain = ?, ti_detail = ? WHERE date = ? AND ti_statut = 'attente'").bind(tiCout, d, x.date).run();
          if ((x.dq_statut || 'attente') === 'attente') await db.prepare("UPDATE td_ticket_test SET dq_statut = 'rembourse', dq_gain = ?, dq_detail = ? WHERE date = ? AND dq_statut = 'attente'").bind(dqCout, d, x.date).run();
        }
        continue;
      }
      const det = await detailCourse(db, pmuDate(x.date), x.r, b.c);
      if ((!det.rapports || !det.rapports.length) && x.date >= auj) continue; // rapports pas encore publiés
      det.rapports = det.rapports || [];
      const arrivee5 = JSON.stringify((det.arrivee || []).slice(0, 5));
      // Chaque approche se règle séparément, anti-double sur son propre statut : l'une peut attendre
      // son rapport pendant que l'autre est déjà comptée, aucune ne peut être comptée deux fois.
      const approches = [
        { champ: '', statut: x.statut, cout: x.cout, jeu: { t: 'MU', en: 4, formule: 'combine', chevaux, mise: MISE_COMB } },
        { champ: 'ti_', statut: x.ti_statut || 'attente', cout: tiCout, jeu: { t: 'TI', formule: 'unitaire', chevaux, mise: MISE_COMB_TIERCE } },
        { champ: 'dq_', statut: x.dq_statut || 'attente', cout: dqCout, jeu: { t: 'DQ', formule: 'unitaire', chevaux: chevaux.slice(0, 3), mise: MISE_COMB_DQ } },
      ];
      for (const a of approches) {
        if (a.statut !== 'attente') continue;
        let e = evaluer(a.jeu, det);
        if (!e && x.date < auj) e = { gains: a.cout, detail: ['Rapport jamais publié par le PMU : remboursé'] };
        if (!e) continue; // combinaison gagnante, rapport en attente : on réessaiera
        const gain = r2(e.gains);
        const statut = gain > 0 ? (gain === a.cout && e.detail.every((d) => /rembours/i.test(d)) ? 'rembourse' : 'gagne') : 'perdu';
        const detail = JSON.stringify((e.detail || []).map((d) => String(d).replace(/ neurones/g, ' €')));
        if (a.champ === 'ti_' || a.champ === 'dq_')
          await db.prepare(`UPDATE td_ticket_test SET ${a.champ}statut = ?, ${a.champ}gain = ?, arrivee = ?, ${a.champ}detail = ? WHERE date = ? AND ${a.champ}statut = 'attente'`)
            .bind(statut, gain, arrivee5, detail, x.date).run();
        else
          await db.prepare("UPDATE td_ticket_test SET statut = ?, gain = ?, arrivee = ?, detail = ?, regle = datetime('now') WHERE date = ? AND statut = 'attente'")
            .bind(statut, gain, arrivee5, detail, x.date).run();
      }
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
  // Bilan séparé par approche, jamais mélangé : Multi, Tiercé (tierce.*) et 2 sur 4 (deuxSurQuatre.*).
  const bilanDe = (get, filtre) => {
    const liste = filtre ? joues.filter(filtre) : joues;
    const regles = liste.filter((t) => get(t).statut !== 'attente');
    const mise = r2(regles.reduce((s, t) => s + get(t).cout, 0));
    const percu = r2(regles.reduce((s, t) => s + (get(t).gain || 0), 0));
    return { joues: liste.length, regles: regles.length, touches: regles.filter((t) => get(t).statut === 'gagne').length,
      abandons: histo.filter((t) => t.statut === 'abandon').length,
      mise, percu, net: r2(percu - mise), rendement: mise > 0 ? Math.round(percu / mise * 100) / 100 : null,
      termine: joues.length >= TEST_COURSES };
  };
  return {
    debut: TEST_DEBUT, objectif: TEST_COURSES, cout: TEST_COUT, coutTierce: TEST_COUT_TIERCE, coutDQ: TEST_COUT_DQ, aujourdhui: auj,
    ticket: histo.find((t) => t.date === iso) || null,
    prochain: histo.find((t) => t.date === demain) || null,
    bilan: bilanDe((t) => t),
    bilanTierce: bilanDe((t) => t.tierce),
    bilanDQ: bilanDe((t) => t.deuxSurQuatre),
    periodes: (() => { const aujP = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }); const precP = new Date(Date.UTC(+aujP.slice(0,4), +aujP.slice(5,7)-2, 1)).toISOString().slice(0,7);
      const F = { mois: (t) => t.date.slice(0,7) === aujP.slice(0,7), moisPrecedent: (t) => t.date.slice(0,7) === precP, annee: (t) => t.date.slice(0,4) === aujP.slice(0,4), anneePrecedente: (t) => t.date.slice(0,4) === String(+aujP.slice(0,4)-1) };
      const o = {}; for (const k of Object.keys(F)) o[k] = { multi: bilanDe((t) => t, F[k]), tierce: bilanDe((t) => t.tierce, F[k]), dq: bilanDe((t) => t.deuxSurQuatre, F[k]) }; return o; })(),
    historique: histo,
  };
}
