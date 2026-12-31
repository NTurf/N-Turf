// Course par course : règle de synthèse, enrichissement automatique et bilan/tri.
// Bruno saisit ses deux classements dans son fichier ; le site complète tout seul
// (partants, cotes figées avant le départ, drivers, entraîneurs…) et archive avec la synthèse.
import { BASE, norm, memeHippo, cache, get, preparer, trouverReunion, detailReunion } from './_pmu.js';
import { lireContenu, ecrireContenu } from './_auth.js';
import { CPC_ARCHIVE_SEED } from './_cpc_archive_seed.js';
import { statFr, nbSecours } from './_stat_fr.js';

const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '');
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const numCourse = (c) => parseInt(String(c || '').replace(/\D/g, ''), 10) || 0;
const numReunion = (re) => parseInt(String((re && re.nom) || '').replace(/\D/g, ''), 10) || 0;
// Nom d'hippodrome du PMU mis en forme : « CAGNES/MER » -> « Cagnes/Mer »
const joliNom = (s) => String(s || '').toLowerCase().replace(/(^|[\s/-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase())
  .replace(/\b(De|Du|Des|La|Le|Les|Sur|En|Et|D'|L')\b/g, (m) => m.toLowerCase()).replace(/^./, (c) => c.toUpperCase());

// Règle gelée (analyse du 25/12/2026 sur 1 133 courses) : les deux classements de Bruno,
// « meilleur rang d'abord », puis cité 2 fois, puis somme des rangs (absent = 9).
// Les autres classements du fichier sont hors calcul ; le coup de cœur reste affiché à part.
// Les noms des sources ne sont jamais affichés publiquement (demande de Bruno, 25/12/2026).
export function syntheseMeilleurRang(pt, zt) {
  const A = nums(pt), B = nums(zt);
  if (!A.length || !B.length) return null;
  const rang = (L, n) => { const i = L.indexOf(n); return i < 0 ? 9 : i + 1; };
  return [...new Set([...A, ...B])].map((n) => {
    const ra = rang(A, n), rb = rang(B, n);
    return { n, meilleur: Math.min(ra, rb), fois: (ra < 9 ? 1 : 0) + (rb < 9 ? 1 : 0), somme: ra + rb };
  }).sort((x, y) => x.meilleur - y.meilleur || y.fois - x.fois || x.somme - y.somme || x.n - y.n)
    .slice(0, 8).map((x) => x.n);
}

export function appliquerRegleCpc(d) {
  const stats = { courses: 0, recalculees: 0, top3Changes: 0, sansSources: 0 };
  if (!d || !Array.isArray(d.reunions)) return stats;
  delete d.regle;
  for (const re of d.reunions) for (const c of re.courses || []) {
    stats.courses++;
    const j = c.sources || c.journaux || {};
    const s = syntheseMeilleurRang(j.a || j.parisTurf, j.b || j.zeturf);
    if (s && s.length) {
      if (!c.syntheseExcel) c.syntheseExcel = c.synthese || [];
      const avant = (c.syntheseExcel || []).slice(0, 3).join('-');
      if (avant !== s.slice(0, 3).join('-')) stats.top3Changes++;
      c.synthese = s; stats.recalculees++;
    } else stats.sansSources++;
  }
  return stats;
}

const citesDe = (c) => { const j = c.sources || c.journaux || {}; return [...new Set([
  ...nums(c.synthese), ...nums(c.choix), ...nums(c.notes),
  ...nums(j.a || j.parisTurf), ...nums(j.b || j.zeturf), ...nums(j.c || j.geny), ...nums(j.coeur || j.zenico),
])]; };

// Enrichissement automatique au moment de la saisie/publication : aucun geste en plus pour Bruno.
// La cote est la dernière connue avant le départ, figée à la publication ; après le départ,
// on ne la réécrit jamais (on reprend celle déjà figée, sinon elle reste absente).
export async function enrichirCpc(db, d) {
  const regle = appliquerRegleCpc(d);
  const iso = isoDe(d && d.date);
  if (!iso || !Array.isArray(d.reunions)) return { enrichies: 0, cotes: 0, ...regle };
  await preparer(db);
  const dp = pmuDate(iso);
  let prog = null;
  try { prog = await cache(db, 'prog-' + dp, 600, () => get(`${BASE}/${dp}`)); } catch (e) { prog = null; }
  const reunions = (prog && prog.programme && prog.programme.reunions) || [];
  if (!reunions.length) return { enrichies: 0, cotes: 0, ...regle };
  // cotes déjà figées (publication précédente, attente ou bascule) : jamais écrasées après le départ
  const anciennes = new Map();
  for (const cle of ['cpc-' + iso, 'cpc_attente', 'cpc']) {
    try {
      const old = await lireContenu(db, cle);
      if (!old || isoDe(old.date) !== iso) continue;
      for (const re of old.reunions || []) for (const c of re.courses || []) {
        const ch = c.enrichissement && c.enrichissement.chevaux;
        if (Array.isArray(ch)) for (const x of ch) if (x && x.cote > 0) anciennes.set(norm(re.hippodrome || re.brut) + '|' + numCourse(c.course) + '|' + x.n, x);
      }
    } catch (e) { /* pas d'ancienne publication */ }
  }
  let enrichies = 0, cotes = 0;
  const maintenant = Date.now();
  for (const re of d.reunions) {
    const reu = trouverReunion(reunions, re.brut || re.hippodrome, re.nom);
    if (!reu) continue;
    // Réunion remplie sans nom d'hippodrome dans le fichier : le nom juste
    // est remis d'après le programme, par le numéro de réunion.
    if (!re.hippodrome && reu.hippodrome) {
      re.hippodrome = joliNom(reu.hippodrome.libelleCourt || reu.hippodrome.libelleLong);
      if (!re.brut) re.brut = re.hippodrome;
    }
    let details = [];
    try { details = await detailReunion(db, dp, reu); } catch (e) { details = []; }
    for (const c of re.courses || []) {
      const num = numCourse(c.course);
      const det = details.find((x) => x.num === num);
      if (!det) continue;
      // gains et palmarès : dans les partants bruts du PMU, déjà en cache via detailReunion
      let bruts = {};
      try {
        const parts = await cache(db, `part-${dp}-R${reu.numOfficiel}C${num}`, 1800, () => get(`${BASE}/${dp}/R${reu.numOfficiel}/C${num}/participants`));
        for (const p of (parts && parts.participants) || []) bruts[p.numPmu] = p;
      } catch (e) { bruts = {}; }
      const parti = det.heure && det.heure <= maintenant;
      const parNum = new Map((det.partants || []).map((p) => [p.n, p]));
      const chevaux = citesDe(c).map((n) => {
        const p = parNum.get(n), b = bruts[n] || {}, g = b.gainsParticipant || {};
        const avant = anciennes.get(norm(re.hippodrome || re.brut) + '|' + num + '|' + n);
        let cote = null, coteFigeeLe = null;
        if (!parti && p && p.cote > 0) { cote = p.cote; coteFigeeLe = new Date(maintenant).toISOString(); }
        else if (avant) { cote = avant.cote; coteFigeeLe = avant.coteFigeeLe || null; }
        if (cote) cotes++;
        return {
          n, nom: (p && p.nom) || b.nom || '', cote, coteFigeeLe, np: !!(p && p.np),
          age: (p && p.age) || null, sexe: (p && p.sexe) || '', monte: (p && p.monte) || '',
          entr: (p && p.entr) || '', fer: (p && p.fer) || '', recul: (p && p.recul) || 0,
          poids: (p && p.poids) || null, corde: (p && p.corde) || null, oeil: (p && p.oeil) || '',
          musique: (p && p.musique) || '', gains: g.gainsCarriere ? Math.round(g.gainsCarriere / 100) : null,
          gainsAnnee: g.gainsAnneeEnCours ? Math.round(g.gainsAnneeEnCours / 100) : null,
          courses: b.nombreCourses || null, victoires: b.nombreVictoires || null, places: b.nombrePlaces || null,
        };
      }).filter((x) => x.nom || x.cote);
      c.enrichissement = {
        figeeLe: new Date(maintenant).toISOString(), source: 'PMU (données déjà aspirées par le site)',
        course: {
          reunion: reu.numOfficiel, libelle: det.libelle || '', heure: det.heure || null,
          discipline: det.discipline || '', specialite: det.specialite || '', distance: det.distance || null,
          allocation: det.allocation || null, corde: det.corde || '', categorie: det.categorie || '',
          partants: (det.partants || []).filter((p) => !p.np).length,
          nonPartants: (det.partants || []).filter((p) => p.np).length,
        },
        chevaux,
      };
      enrichies++;
    }
  }
  return { enrichies, cotes, ...regle };
}

// ---------- Bilan et tri ----------
// Fusion sans doublon : archive importée du fichier (1 142 courses) + archive Excel republiée
// + synthèses publiées sur le site (enrichies). Clé : date + hippodrome + course, la plus riche gagne.
const cleCourse = (d, h, c) => d + '|' + norm(h) + '|' + numCourse(c);
const richesse = (x) => (x.pt && x.pt.length ? 2 : 0) + (x.zt && x.zt.length ? 2 : 0) + (x.ge && x.ge.length ? 1 : 0)
  + (x.ze && x.ze.length ? 1 : 0) + (x.g ? 2 : 0) + (x.cotes3 && x.cotes3[0] ? 2 : 0) + (x.enrichissement ? 3 : 0);
const disciplineDe = (x) => {
  const s = String((x.enrichissement && x.enrichissement.course && x.enrichissement.course.discipline) || x.di || '');
  if (/ATTELE|MONTE|trot/i.test(s)) return 'Trot';
  if (/HAIE|STEEPLE|CROSS|haies|obstacle/i.test(s)) return 'Haies';
  if (/PLAT|plat/i.test(s)) return 'Plat';
  return 'Autre';
};
const coteFavori = (x) => {
  if (x.cotes3 && x.cotes3[0] > 0) return x.cotes3[0];
  const ch = x.enrichissement && x.enrichissement.chevaux;
  const f = Array.isArray(ch) && ch.find((y) => y.n === (x.s || [])[0]);
  return f && f.cote > 0 ? f.cote : null;
};

async function coursesFusionnees(db) {
  const M = new Map();
  const ajouter = (x) => {
    if (!x || !x.d || !Array.isArray(x.s) || !x.s.length || !Array.isArray(x.a) || x.a.length < 2) return;
    const k = cleCourse(x.d, x.h, x.c), old = M.get(k);
    if (!old || richesse(x) > richesse(old)) M.set(k, old ? { ...old, ...x, enrichissement: x.enrichissement || old.enrichissement, cotes3: x.cotes3 && x.cotes3[0] ? x.cotes3 : old.cotes3 } : x);
    else if (x.enrichissement && !old.enrichissement) old.enrichissement = x.enrichissement;
  };
  for (const x of CPC_ARCHIVE_SEED) ajouter(x);
  try {
    const a = await lireContenu(db, 'cpc_archive');
    for (const c of (a && a.courses) || []) ajouter({
      d: isoDe(c.d), h: c.h, di: c.di, c: c.c, s: nums(c.s), a: nums(c.a),
      g: c.g > 0 ? c.g : null, p: (c.p || []).map((v) => (v > 0 ? v : null)),
      cg: c.cg > 0 ? c.cg : null, t: c.t > 0 ? c.t : null, m4: c.m4 > 0 ? c.m4 : null, s4: c.s4 > 0 ? c.s4 : null,
    });
  } catch (e) { /* archive Excel pas encore publiée */ }
  // synthèses publiées sur le site, enrichies à la saisie ; résultat complété après la course (borné)
  let snapshots = [];
  try {
    const r = await db.prepare("SELECT cle, data FROM contenu WHERE cle LIKE 'cpc-20%' ORDER BY cle DESC LIMIT 120").all();
    snapshots = (r.results || []).map((x) => { try { return { cle: x.cle, d: JSON.parse(x.data) }; } catch (e) { return null; } }).filter(Boolean);
  } catch (e) { snapshots = []; }
  let datesACompleter = 0;
  for (const snap of snapshots) {
    const d = snap.d, iso = isoDe(d.date);
    if (!iso) continue;
    const manqueResultat = (d.reunions || []).some((re) => (re.courses || []).some((c) => c.enrichissement && !c.resultat && !(c.arrivee && c.arrivee.length)));
    if (manqueResultat && iso <= new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }) && datesACompleter < 2) {
      datesACompleter++;
      try {
        await preparer(db);
        const dp = pmuDate(iso);
        const prog = await cache(db, 'prog-' + dp, 600, () => get(`${BASE}/${dp}`));
        const reunions = (prog && prog.programme && prog.programme.reunions) || [];
        let touche = false;
        for (const re of d.reunions || []) {
          const reu = trouverReunion(reunions, re.brut || re.hippodrome, re.nom);
          if (!reu) continue;
          const details = await detailReunion(db, dp, reu);
          for (const c of re.courses || []) {
            const det = details.find((x) => x.num === numCourse(c.course));
            if (!det || !det.arrivee || det.arrivee.length < 2) continue;
            const rap = (nom) => { const r = (det.rapports || []).find((x) => x.nom === nom); return r ? r.euros : null; };
            c.resultat = {
              arrivee: det.arrivee.slice(0, 4),
              rapports: { g: rap('Gagnant'), p: [rap('Placé ' + det.arrivee[0]), rap('Placé ' + det.arrivee[1]), rap('Placé ' + det.arrivee[2])] },
            };
            touche = true;
          }
        }
        if (touche) await ecrireContenu(db, snap.cle, d);
      } catch (e) { /* on réessaiera au prochain bilan */ }
    }
    for (const re of d.reunions || []) for (const c of re.courses || []) {
      const arr = (c.resultat && c.resultat.arrivee) || c.arrivee || [];
      const rp = (c.resultat && c.resultat.rapports) || {};
      ajouter({
        d: iso, h: re.hippodrome || re.brut, di: re.discipline, c: c.course,
        pt: nums((c.sources || c.journaux || {}).a || (c.journaux || {}).parisTurf),
        zt: nums((c.sources || c.journaux || {}).b || (c.journaux || {}).zeturf),
        ge: nums((c.sources || c.journaux || {}).c || (c.journaux || {}).geny),
        ze: nums((c.sources || c.journaux || {}).coeur || (c.journaux || {}).zenico),
        s: nums(c.synthese), a: nums(arr), g: rp.g || (c.rapports && c.rapports.Gagnant) || null,
        p: rp.p || [c.rapports && c.rapports['Placé 1er'], c.rapports && c.rapports['Placé 2e'], c.rapports && c.rapports['Placé 3e']],
        enrichissement: c.enrichissement || null,
      });
    }
  }
  return [...M.values()].sort((a, b) => a.d.localeCompare(b.d));
}

function bilanListe(L) {
  const b = { courses: L.length, gagnantDans3: 0, deuxDans3: 0, mise: 0, retour: 0 };
  for (const x of L) {
    const top3 = x.s.slice(0, 3), arr3 = x.a.slice(0, 3);
    if (top3.includes(x.a[0])) b.gagnantDans3++;
    if (top3.filter((n) => arr3.includes(n)).length >= 2) b.deuxDans3++;
    if (x.g > 0 && x.p && x.p[0] > 0) {
      for (const n of top3) {
        b.mise += 2;
        if (x.a[0] === n) b.retour += x.g;
        const pos = arr3.indexOf(n);
        if (pos >= 0 && x.p[pos] > 0) b.retour += x.p[pos];
      }
    }
  }
  b.rendement = b.mise ? Math.round((b.retour / b.mise) * 1000) / 1000 : null;
  return b;
}

export async function bilanCpc(db) {
  const L = await coursesFusionnees(db);
  const parDiscipline = {};
  for (const disc of ['Trot', 'Plat', 'Haies', 'Autre']) {
    const x = L.filter((c) => disciplineDe(c) === disc);
    if (x.length) parDiscipline[disc] = bilanListe(x);
  }
  // Public : seule la synthèse N-TURF, rang par rang. Le détail par source reste interne,
  // jamais servi par l'API publique (demande de Bruno, 25/12/2026).
  const journaux = {};
  for (const [cle, nom] of [['s', 'Synthèse N-TURF']]) {
    const courses = L.filter((x) => Array.isArray(x[cle]) && x[cle].length);
    const rangs = [];
    for (let r = 0; r < 8; r++) {
      let n = 0, gagnant = 0, mise = 0, retour = 0;
      for (const x of courses) {
        const cheval = x[cle][r];
        if (!cheval) continue;
        n++;
        if (x.a[0] === cheval) gagnant++;
        if (x.g > 0 && x.p && x.p[0] > 0) {
          mise += 2;
          if (x.a[0] === cheval) retour += x.g;
          const pos = x.a.slice(0, 3).indexOf(cheval);
          if (pos >= 0 && x.p[pos] > 0) retour += x.p[pos];
        }
      }
      rangs.push({ rang: r + 1, courses: n, gagnant, rendement: mise ? Math.round((retour / mise) * 1000) / 1000 : null });
    }
    journaux[nom] = { courses: courses.length, rangs, gagnantNonCite: courses.filter((x) => !x[cle].includes(x.a[0])).length };
  }
  // Tri par cote du favori de la synthèse (cote figée avant le départ, ou cote du fichier)
  const tranches = [['≤ 3', 0, 3], ['3 à 5', 3, 5], ['5 à 8', 5, 8], ['> 8', 8, Infinity]];
  const triCote = tranches.map(([lib, min, max]) => ({
    tranche: lib,
    ...bilanListe(L.filter((x) => { const c = coteFavori(x); return c && c > min && c <= max; })),
  })).filter((x) => x.courses);
  // Rattachement rétroactif : ce que le site connaît déjà de ces courses (annuaire des partants)
  let rattachees = 0, chevauxRattaches = 0;
  try {
    const r = await db.prepare(`SELECT x.jour, x.course, x.num, x.hippo, x.cheval,
      e.nom AS entr, m.nom AS monte FROM an_partants x
      LEFT JOIN an_pros e ON e.id = x.entr LEFT JOIN an_pros m ON m.id = x.monte
      WHERE x.jour >= '2026-03-21'`).all();
    const parCourse = new Map();
    for (const x of r.results || []) {
      const k = x.jour + '|' + norm(x.hippo) + '|' + x.course;
      if (!parCourse.has(k)) parCourse.set(k, []);
      parCourse.get(k).push(x);
    }
    for (const x of L) {
      const parts = parCourse.get(cleCourse(x.d, x.h, x.c));
      if (!parts || !parts.length) continue;
      rattachees++;
      const cites = new Set([...x.s, ...(x.pt || []), ...(x.zt || [])]);
      chevauxRattaches += parts.filter((p) => cites.has(p.num) && (p.monte || p.entr)).length;
    }
  } catch (e) { /* annuaire pas encore créé */ }
  const annee = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }).slice(0, 4);
  const anneePrecedente = String(+annee - 1);
  return {
    annee, anneePrecedente,
    bilanAnnee: bilanListe(L.filter((x) => x.d.slice(0, 4) === annee)),
    bilanAnneePrecedente: bilanListe(L.filter((x) => x.d.slice(0, 4) === anneePrecedente)),
    bilanHistorique: bilanListe(L),
    courses: L.length,
    depuis: L.length ? L[0].d : null, jusqua: L.length ? L[L.length - 1].d : null,
    archiveImportee: CPC_ARCHIVE_SEED.length,
    parDiscipline, journaux, triCote,
    cotesConnues: L.filter((x) => coteFavori(x)).length,
    enrichies: L.filter((x) => x.enrichissement).length,
    rattachees, chevauxRattaches,
  };
}

// Chevaux repérés par Bruno, envoyés en captures le 28/12/2026 au soir, à afficher
// en étoile bleue sur la liste des partants (demande de Bruno le 29/12/2026).
// Huit courent le 29/12/2026 (Vincennes et Deauville), le dernier le 30/12/2026.
// Aucune provenance ni méthode ne paraît publiquement : seulement l'étoile bleue.
export const REPERES_CAPTURES_28_12 = [
  'EL DORADO BAR', 'MICOLEO', 'KISS ME TO LIVE', 'OASIS BAY', 'MILADY OF PARIS',
  'SIGNOR GALLI', 'HIGH VIOLET', 'CIACCINO', 'MAGIC DE BELLA',
];
const cleRepere = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Ajoute ces repérés à une journée du course par course, sans doublon, sans rien retirer.
// Renvoie vrai si la journée a changé.
export function fusionReperesCaptures(cpc) {
  if (!cpc || !Array.isArray(cpc.reunions)) return false;
  const iso = isoDe(cpc.date);
  if (iso !== '2026-12-29' && iso !== '2026-12-30') return false;
  const avant = Array.isArray(cpc.reperes) ? cpc.reperes : [];
  const vus = new Set(avant.map(cleRepere));
  const ajout = REPERES_CAPTURES_28_12.filter((n) => !vus.has(cleRepere(n)));
  if (!ajout.length) return false;
  cpc.reperes = avant.concat(ajout);
  return true;
}

// Alerte ⚡ demandée par Bruno le 30/12/2026 au matin : le n°5 Fève dans
// le Quinté+ de Deauville (R1C1, Prix de Giverny), cheval qu'il suit
// depuis longtemps et dont il juge la cote énorme. Marque seule, sans
// explication publique, réservée aux participants du jour et à
// l'administration comme les autres repérages. Ajoutée à la journée du
// course par course sans doublon, sans rien retirer.
export function fusionAlertesBruno(cpc) {
  if (!cpc || !Array.isArray(cpc.reunions)) return false;
  if (isoDe(cpc.date) !== '2026-12-30') return false;
  let change = false;
  for (const re of cpc.reunions) {
    const nom = String(re.brut || re.hippodrome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    if (!nom.includes('DEAUVILLE')) continue;
    for (const c of re.courses || []) {
      if (parseInt(String(c.course).replace(/\D/g, ''), 10) !== 1) continue;
      const avant = Array.isArray(c.alerte) ? c.alerte : [];
      if (!avant.some((x) => Number(x && x.n) === 5)) {
        c.alerte = avant.concat([{ n: 5, t: 'b' }]);
        change = true;
      }
    }
  }
  return change;
}

// Pronostics de Bruno à Deauville le 29/12/2026, envoyés en captures le
// 28/12/2026 au soir et oubliés dans la bascule du matin (seule Vincennes
// avait été publiée, Deauville tombait donc sur la sélection statistique
// de quatre chevaux, ce que Bruno a signalé le 29/12/2026 à 13 h 33).
// Deux classements A et B, synthèse par la règle gelée du site, en entier,
// jamais réduite à quatre choix. Synthèse seulement en public : aucune
// provenance, aucune méthode, aucun nom de source.
const DEAUVILLE_29_12 = [
  { course: 'C1', a: [3, 4, 6, 11, 12, 13, 7], b: [3, 4, 11, 7, 12, 6, 13] },
  { course: 'C2', a: [13, 9, 4, 2, 8, 11], b: [13, 2, 9, 8, 4, 3, 11] },
  { course: 'C3', a: [12, 1, 5, 8, 6, 7, 4], b: [12, 8, 1, 5, 7, 6, 10] },
  { course: 'C4', a: [4, 1, 8, 10, 7, 2, 6], b: [4, 8, 10, 1, 7, 12, 2] },
  { course: 'C5', a: [1, 3, 7, 11, 12, 4, 8, 6], b: [12, 7, 3, 13, 1, 11, 8, 9] },
  { course: 'C6', a: [3, 5, 2, 6, 9, 10, 8], b: [3, 5, 9, 10, 2, 6] },
  { course: 'C7', a: [1, 6, 7, 10, 4, 13, 2], b: [1, 6, 13, 7, 10, 4] },
  { course: 'C8', a: [2, 5, 7, 3], b: [5, 2, 3, 7] },
];
// Remet Deauville dans la journée du 29/12/2026 si la réunion ou une de ses
// courses manque, sans toucher aux réunions déjà publiées ni aux arrivées.
// Renvoie vrai si la journée a changé.
export function fusionDeauvilleCaptures(cpc) {
  if (!cpc || !Array.isArray(cpc.reunions) || isoDe(cpc.date) !== '2026-12-29') return false;
  let re = cpc.reunions.find((x) => norm(x.hippodrome || x.brut).includes('deauville'));
  let change = false;
  if (!re) {
    re = { nom: 'Réunion 4', hippodrome: 'Deauville', brut: 'Deauville', discipline: 'Plat', courses: [] };
    cpc.reunions.push(re); change = true;
  }
  if (!Array.isArray(re.courses)) re.courses = [];
  for (const d of DEAUVILLE_29_12) {
    const c = re.courses.find((x) => numCourse(x.course) === numCourse(d.course));
    if (c && Array.isArray(c.synthese) && c.synthese.length) continue;
    const neuf = {
      course: d.course, sources: { a: d.a.slice(), b: d.b.slice() },
      synthese: syntheseMeilleurRang(d.a, d.b) || d.a.slice(0, 8),
      choix: [], notes: [], arrivee: [], rapports: {},
    };
    if (c) Object.assign(c, neuf); else re.courses.push(neuf);
    change = true;
  }
  re.courses.sort((x, y) => numCourse(x.course) - numCourse(y.course));
  return change;
}
// Pronostics de Cagnes-sur-Mer le 29/12/2026, créés le jour même à la
// demande de Bruno (13 h 33 : « les pronos ont de nouveau disparu »,
// « C'est marqué la synthèse arrive ») : les captures envoyées le
// 28/12/2026 au soir ne contenaient que Vincennes et Deauville, la
// réunion de Cagnes-sur-Mer n'était donc rangée nulle part sur le site.
// Deux classements relus le 29/12/2026, synthèse par la règle gelée du
// site, en entier, jamais réduite à quatre choix. Synthèse seulement
// en public : aucune provenance, aucune méthode, aucun nom de source.
const CAGNES_29_12 = [
  { course: 'C1', a: [4, 5, 1, 8, 6], b: [4, 8, 5, 2] },
  { course: 'C2', a: [4, 1, 3, 8, 2, 5], b: [4, 1, 2, 3] },
  { course: 'C3', a: [3, 4, 5, 6, 1, 9], b: [4, 1, 3, 9, 2] },
  { course: 'C4', a: [3, 1, 4, 5, 9, 8], b: [1, 4, 3, 5, 9] },
  { course: 'C5', a: [2, 7, 3, 14, 8, 4], b: [14, 2, 13, 3, 7, 8, 4] },
  { course: 'C6', a: [10, 3, 9, 2, 8, 5], b: [6, 10, 3, 2, 9] },
  { course: 'C7', a: [4, 1, 5, 8, 2, 6], b: [5, 2, 4, 8, 9] },
];
// Remet Cagnes-sur-Mer dans la journée du 29/12/2026 si la réunion ou
// une de ses courses manque, sans toucher aux réunions déjà publiées
// ni aux arrivées. Renvoie vrai si la journée a changé.
export function fusionCagnesCaptures(cpc) {
  if (!cpc || !Array.isArray(cpc.reunions) || isoDe(cpc.date) !== '2026-12-29') return false;
  let re = cpc.reunions.find((x) => norm(x.hippodrome || x.brut).includes('cagnes'));
  let change = false;
  if (!re) {
    re = { nom: 'Réunion 3', hippodrome: 'Cagnes-sur-Mer', brut: 'Cagnes-sur-Mer', discipline: 'Obstacle', courses: [] };
    cpc.reunions.push(re); change = true;
  }
  if (!Array.isArray(re.courses)) re.courses = [];
  for (const d of CAGNES_29_12) {
    const c = re.courses.find((x) => numCourse(x.course) === numCourse(d.course));
    if (c && Array.isArray(c.synthese) && c.synthese.length) continue;
    const neuf = {
      course: d.course, sources: { a: d.a.slice(), b: d.b.slice() },
      synthese: syntheseMeilleurRang(d.a, d.b) || d.a.slice(0, 8),
      choix: [], notes: [], arrivee: [], rapports: {},
    };
    if (c) Object.assign(c, neuf); else re.courses.push(neuf);
    change = true;
  }
  re.courses.sort((x, y) => numCourse(x.course) - numCourse(y.course));
  return change;
}
// Réunions préparées par Bruno mais absentes de la journée publiée (attente
// ou absorption privée du fichier) : on les remet en place, sans écraser
// une réunion ou une course déjà publiée. Renvoie vrai si ça a changé.
async function fusionReunionsManquantes(db, cpc, auj) {
  let change = false;
  // 29/12/2026 (Bruno, 13 h 45 : « les pronos ont de nouveau disparu »,
  // « C'est marqué la synthèse arrive » à Cagnes-sur-Mer) : on cherche la
  // journée préparée par Bruno partout où elle a pu être rangée — archive
  // du jour, attente, absorption privée du fichier — et on recalcule la
  // synthèse depuis ses deux classements quand elle n'est pas encore
  // écrite dans la course. Une réunion déjà publiée n'est jamais écrasée,
  // une course déjà publiée non plus : on ne remet que ce qui manque.
  for (const cle of ['cpc-' + auj, 'cpc_attente', 'cpc_prive-' + auj]) {
    let autre = null;
    try { autre = await lireContenu(db, cle); } catch (e) { autre = null; }
    if (!autre || isoDe(autre.date) !== auj || !Array.isArray(autre.reunions)) continue;
    try { appliquerRegleCpc(autre); } catch (e) { /* synthèse déjà écrite */ }
    if (Array.isArray(autre.reperes) && autre.reperes.length) {
      const avant = Array.isArray(cpc.reperes) ? cpc.reperes : [];
      const vus = new Set(avant.map(cleRepere));
      const ajout = autre.reperes.filter((n) => !vus.has(cleRepere(n)));
      if (ajout.length) { cpc.reperes = avant.concat(ajout); change = true; }
    }
    for (const re of autre.reunions) {
      const nom = re.hippodrome || re.brut;
      const utiles = (re.courses || []).filter((c) => Array.isArray(c.synthese) && c.synthese.length);
      if (!utiles.length) continue;
      // Une réunion utile sans nom d'hippodrome n'est plus sautée : elle
      // est rattachée par son numéro de réunion, ou remise telle quelle
      // pour être retrouvée par ce numéro à l'affichage.
      const deja = cpc.reunions.find((x) => (nom && memeHippo(x.hippodrome || x.brut, nom))
        || (numReunion(re) && numReunion(x) === numReunion(re)));
      if (!deja) { cpc.reunions.push(re); change = true; continue; }
      if (!deja.hippodrome && nom) { deja.hippodrome = nom; deja.brut = deja.brut || re.brut || nom; change = true; }
      if (!Array.isArray(deja.courses)) deja.courses = [];
      for (const c of utiles) {
        const ici = deja.courses.find((x) => numCourse(x.course) === numCourse(c.course));
        if (!ici) { deja.courses.push(c); change = true; }
        else if (!Array.isArray(ici.synthese) || !ici.synthese.length) { Object.assign(ici, c); change = true; }
      }
      deja.courses.sort((x, y) => numCourse(x.course) - numCourse(y.course));
    }
  }
  // Réunion déjà publiée sans nom d'hippodrome : on signale un changement
  // pour que l'enrichissement remette le nom juste d'après le programme,
  // par le numéro de réunion, sans geste de Bruno.
  if ((cpc.reunions || []).some((re) => !(re.hippodrome || re.brut)
    && (re.courses || []).some((c) => Array.isArray(c.synthese) && c.synthese.length))) change = true;
  return change;
}


// Synthèse N-TURF du 30/12/2026, préparée le 29/12/2026 au soir à la
// demande de Bruno, qui n'avait plus le temps de remplir son fichier pour
// demain. Les quatre réunions françaises, en entier, jamais réduites à
// quatre choix. Synthèse seulement en public : aucune provenance, aucune
// méthode. Si Bruno dépose son propre fichier, ses synthèses passent
// devant : ce secours ne remplit que ce qui manque.
const SECOURS_30_12 = [
  { nom: 'Réunion 1', hippodrome: 'Deauville', brut: 'Deauville', discipline: 'Plat', courses: [
    ['C1', [12, 16, 7, 13, 3, 4, 5, 8]], ['C2', [7, 9, 8, 2, 6, 1, 3]],
    ['C3', [1, 7, 8, 2, 3, 6]], ['C4', [8, 2, 4, 1, 10, 6]],
    ['C5', [2, 1, 7, 11, 5, 6, 14, 4]], ['C6', [6, 5, 3, 9, 11, 10, 4]],
    ['C7', [10, 12, 14, 13, 2, 1, 6, 8]], ['C8', [3, 1, 11, 8, 7, 6, 12, 5]],
  ] },
  { nom: 'Réunion 3', hippodrome: 'Pontchâteau', brut: 'Pontchâteau', discipline: 'Trot', courses: [
    ['C1', [17, 8, 3, 16, 7, 13, 15, 4]], ['C2', [18, 13, 3, 17, 14, 4, 11, 5]],
    ['C3', [10, 13, 15, 6, 16, 3, 11, 4]], ['C4', [6, 10, 3, 12, 7, 8, 11]],
    ['C5', [16, 11, 13, 9, 2, 6, 15, 1]], ['C6', [13, 14, 8, 9, 15, 5, 4]],
    ['C7', [3, 13, 9, 8, 12, 7, 4, 6]],
  ] },
  { nom: 'Réunion 4', hippodrome: 'Paris-Vincennes', brut: 'Paris-Vincennes', discipline: 'Trot', courses: [
    ['C1', [10, 7, 12, 11, 3, 5, 9, 8]], ['C2', [7, 9, 11, 1, 2, 6, 12, 5]],
    ['C3', [4, 6, 3, 7, 8]], ['C4', [13, 14, 8, 9, 7, 5, 10, 11]],
    ['C5', [8, 7, 5, 2, 6, 1, 9]], ['C6', [4, 11, 1, 3, 6, 10, 5, 8]],
    ['C7', [8, 6, 1, 7, 9, 3]], ['C8', [6, 1, 9, 5, 7, 11]],
  ] },
  { nom: 'Réunion 6', hippodrome: 'Cagnes-sur-Mer', brut: 'Cagnes-sur-Mer', discipline: 'Trot', courses: [
    ['C1', [10, 13, 12, 11, 5, 3, 9, 4]], ['C2', [15, 3, 8, 10, 13, 6, 12, 5]],
    ['C3', [7, 2, 11, 1, 6, 9, 3, 5]], ['C4', [9, 1, 8, 10, 3, 5, 6, 7]],
    ['C5', [14, 8, 7, 11, 12, 2, 3, 15]], ['C6', [11, 12, 10, 9, 4, 6, 5, 3]],
    ['C7', [11, 1, 4, 2, 6, 3, 12, 5]],
  ] },
];
export function cpcSecours30_12() {
  return {
    date: '30/12/2026', reperes: REPERES_CAPTURES_28_12.slice(),
    reunions: SECOURS_30_12.map((re) => ({
      nom: re.nom, hippodrome: re.hippodrome, brut: re.brut, discipline: re.discipline,
      courses: re.courses.map(([course, synthese]) => ({
        course, synthese: synthese.slice(), choix: [], notes: [], arrivee: [], rapports: {},
      })),
    })),
  };
}
// Remet les réunions ou courses manquantes du 30/12/2026, sans jamais
// écraser une synthèse déjà là. Renvoie vrai si la journée a changé.
export function fusionSecours30_12(cpc) {
  if (!cpc || !Array.isArray(cpc.reunions) || isoDe(cpc.date) !== '2026-12-30') return false;
  let change = false;
  for (const sec of cpcSecours30_12().reunions) {
    let re = cpc.reunions.find((x) => memeHippo(x.hippodrome || x.brut, sec.hippodrome)
      || (numReunion(x) && numReunion(x) === numReunion(sec)));
    if (!re) { cpc.reunions.push(sec); change = true; continue; }
    if (!Array.isArray(re.courses)) re.courses = [];
    for (const c of sec.courses) {
      const ici = re.courses.find((x) => numCourse(x.course) === numCourse(c.course));
      if (!ici) { re.courses.push(c); change = true; }
      else if (!Array.isArray(ici.synthese) || !ici.synthese.length) { ici.synthese = c.synthese; change = true; }
    }
    re.courses.sort((x, y) => numCourse(x.course) - numCourse(y.course));
  }
  return change;
}
// Le 29/12/2026 au soir : la journée de demain est gardée en attente dès
// ce soir, pour que la synthèse paraisse ce soir même dans le course par
// course de demain et bascule demain matin sans geste de Bruno. Une
// attente déjà déposée par Bruno n'est jamais écrasée, seulement complétée.
async function preparerSecours30_12(db) {
  try {
    const att = await lireContenu(db, 'cpc_attente');
    if (att && isoDe(att.date) === '2026-12-30' && Array.isArray(att.reunions)) {
      let change = fusionReperesCaptures(att);
      if (fusionAlertesBruno(att)) change = true;
      if (fusionSecours30_12(att)) change = true;
      if (change) {
        try { await enrichirCpc(db, att); } catch (e) { /* on garde tel quel */ }
        await ecrireContenu(db, 'cpc_attente', att);
      }
      return;
    }
    if (att && isoDe(att.date) > '2026-12-30') return;
    const cand = cpcSecours30_12();
    try { await enrichirCpc(db, cand); } catch (e) { /* on garde tel quel */ }
    await ecrireContenu(db, 'cpc_attente', cand);
  } catch (e) { /* on réessaiera au prochain passage */ }
}


// Synthèse de secours du lendemain (30/12/2026 au soir, Bruno très fatigué,
// pronos de demain peut-être pas faits : « le problème de la synthèse,
// c'est qu'elle a seulement quatre chevaux, alors qu'il en faut selon le
// nombre de partants de quatre à huit »). Dès la veille, toutes les courses
// françaises de demain sont mises en attente en synthèse N-TURF de secours,
// de quatre à huit chevaux selon les partants, bascule du matin sans geste
// de Bruno. Le fichier de Bruno reste prioritaire : une course déjà là avec
// sa synthèse n'est jamais touchée, le secours ne remplit que ce qui manque
// ou une ancienne sélection de secours trop courte. Synthèse seulement en
// public : aucune provenance, aucune méthode, aucune promesse de gain.
async function preparerSecoursDemain(db, auj) {
  try {
    const dem = new Date(Date.parse(auj + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
    const frDem = dem.slice(8, 10) + '/' + dem.slice(5, 7) + '/' + dem.slice(0, 4);
    let att = await lireContenu(db, 'cpc_attente');
    if (att && isoDe(att.date) > dem) return; // une attente plus récente est gardée
    if (att && isoDe(att.date) === auj) return; // attente du jour : bascule d'abord, demain ensuite
    if (att && isoDe(att.date) === dem && att.secoursComplet === dem) return;
    if (!att || isoDe(att.date) !== dem || !Array.isArray(att.reunions)) att = { date: frDem, reunions: [] };
    await preparer(db);
    const prog = await cache(db, 'prog-' + pmuDate(dem), 600, () => get(`${BASE}/${pmuDate(dem)}`));
    const reunions = ((prog && prog.programme && prog.programme.reunions) || []).filter((r) => r.pays && r.pays.code === 'FRA');
    if (!reunions.length) return;
    let change = false, complet = true, budget = 4; // préparation progressive : jamais une page bloquée
    for (const reu of reunions) {
      const hippo = joliNom((reu.hippodrome && (reu.hippodrome.libelleCourt || reu.hippodrome.libelleLong)) || '');
      let re = att.reunions.find((x) => memeHippo(x.hippodrome || x.brut, hippo) || numReunion(x) === reu.numOfficiel);
      if (!re) {
        re = { nom: 'Réunion ' + reu.numOfficiel, hippodrome: hippo, brut: hippo,
          discipline: /ATTELE|MONTE/i.test((reu.courses || [])[0] && reu.courses[0].discipline || '') ? 'Trot' : 'Galop', courses: [] };
        att.reunions.push(re); change = true;
      }
      if (!re.hippodrome && hippo) { re.hippodrome = hippo; re.brut = re.brut || hippo; change = true; }
      if (!Array.isArray(re.courses)) re.courses = [];
      for (const c of reu.courses || []) {
        const ici = re.courses.find((x) => numCourse(x.course) === c.numOrdre);
        // Synthèse de Bruno déjà là : prioritaire, jamais touchée.
        if (ici && Array.isArray(ici.synthese) && ici.synthese.length && !ici.secours) continue;
        if (ici && ici.secours && Array.isArray(ici.synthese) && ici.partantsSecours
          && ici.synthese.length >= Math.min(nbSecours(ici.partantsSecours), ici.partantsSecours)) continue;
        if (budget <= 0) { complet = false; continue; }
        budget--;
        let y = null;
        try { y = await statFr(db, dem, reu, c); } catch (e) { y = null; }
        if (!y || !y.sel || !y.sel.length) { complet = false; continue; }
        const nb = Math.min(nbSecours(y.partants || y.sel.length), y.partants || y.sel.length);
        if (y.sel.length < nb) complet = false;
        if (ici && Array.isArray(ici.synthese) && ici.synthese.length >= nb) continue;
        const neuf = { course: 'C' + c.numOrdre, synthese: y.sel.slice(0, nb), secours: true,
          partantsSecours: y.partants || null, choix: [], notes: [], arrivee: [], rapports: {} };
        if (ici) Object.assign(ici, neuf); else re.courses.push(neuf);
        change = true;
      }
      re.courses.sort((x, y) => numCourse(x.course) - numCourse(y.course));
    }
    if (complet && att.secoursComplet !== dem) { att.secoursComplet = dem; change = true; }
    if (change) {
      if (complet) { try { await enrichirCpc(db, att); } catch (e) { /* on garde tel quel */ } }
      await ecrireContenu(db, 'cpc_attente', att);
    }
  } catch (e) { /* on réessaiera au prochain passage */ }
}

// Bascule automatique du course par course (28/12/2026, Bruno : pronos insérés
// la veille, absents du site le lendemain matin). La journée préparée la veille
// (mise en attente, ou absorbée en privé depuis le fichier) devient la journée
// publiée dès le premier passage du jour, sans geste en plus. On ne publie
// jamais une journée passée, et on ne remplace jamais une journée déjà à jour.
export async function basculerCpcDuJour(db) {
  try {
    const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
    if (auj === '2026-12-29') await preparerSecours30_12(db);
    await preparerSecoursDemain(db, auj);
    const pub = await lireContenu(db, 'cpc');
    if (pub && isoDe(pub.date) >= auj) {
      // Journée déjà publiée mais incomplète (29/12/2026, Bruno à 13 h 33 :
      // Deauville et Cagnes-sur-Mer réduits à quatre choix statistiques
      // parce que seule Vincennes avait été basculée) : on remet en place
      // les repérés, Deauville en entier et toute réunion préparée par
      // Bruno encore absente, sans toucher aux synthèses déjà publiées
      // ni aux arrivées.
      if (isoDe(pub.date) === auj) {
        let change = fusionReperesCaptures(pub);
        if (fusionAlertesBruno(pub)) change = true;
        if (fusionDeauvilleCaptures(pub)) change = true;
        if (fusionCagnesCaptures(pub)) change = true;
        if (await fusionReunionsManquantes(db, pub, auj)) change = true;
        if (fusionDeauvilleCaptures(pub)) change = true;
        if (fusionCagnesCaptures(pub)) change = true;
        if (fusionSecours30_12(pub)) change = true;
        if (change) {
          try { await enrichirCpc(db, pub); } catch (e) { /* on publie tel quel */ }
          await ecrireContenu(db, 'cpc', pub);
          await ecrireContenu(db, 'cpc-' + auj, pub);
          return true;
        }
      }
      return false;
    }
    let cand = await lireContenu(db, 'cpc_attente');
    let attente = !!(cand && isoDe(cand.date) === auj && Array.isArray(cand.reunions));
    if (!attente) {
      cand = await lireContenu(db, 'cpc_prive-' + auj);
      if (!(cand && isoDe(cand.date) === auj && Array.isArray(cand.reunions))) {
        // 28/12/2026 au soir : Bruno absent un à deux jours (deuil familial),
        // fichier course par course en désordre, pronos de demain envoyés en
        // captures. Synthèse N-TURF du 29/12/2026 à Paris-Vincennes préparée
        // à la main pour qu'elle paraisse demain sans geste de sa part.
        // Synthèse seulement : aucune provenance, aucune méthode.
        if (auj === '2026-12-30') { cand = cpcSecours30_12(); }
        else if (auj !== '2026-12-29') {
          // Aucune journée préparée : le secours du jour se construit tout
          // seul, quatre à huit chevaux selon les partants, sans geste.
          await preparerSecoursDemain(db, new Date(Date.parse(auj + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10));
          cand = await lireContenu(db, 'cpc_attente');
          if (!(cand && isoDe(cand.date) === auj && Array.isArray(cand.reunions))) return false;
          attente = true;
        }
        else {
        cand = { date: '29/12/2026', reperes: REPERES_CAPTURES_28_12.slice(), reunions: [{ nom: 'Réunion 1', hippodrome: 'Paris-Vincennes', brut: 'Paris-Vincennes', discipline: 'Trot', courses: [
          { course: 'C1', synthese: [5, 11, 6, 2, 1, 4, 10, 9], choix: [], notes: [], arrivee: [], rapports: {} },
          { course: 'C2', synthese: [16, 14, 12, 1, 15, 4, 13, 8], choix: [], notes: [], arrivee: [], rapports: {} },
          { course: 'C3', synthese: [3, 7, 4, 2, 14, 5, 11, 16], choix: [], notes: [], arrivee: [], rapports: {} },
          { course: 'C4', synthese: [6, 4, 5, 8, 3, 9], choix: [], notes: [], arrivee: [], rapports: {} },
          { course: 'C5', synthese: [13, 6, 3, 8, 1, 12, 5, 9], choix: [], notes: [], arrivee: [], rapports: {} },
          { course: 'C6', synthese: [5, 8, 12, 4, 7, 10, 9], choix: [], notes: [], arrivee: [], rapports: {} },
          { course: 'C7', synthese: [7, 1, 4, 5, 3, 8, 2, 11], choix: [], notes: [], arrivee: [], rapports: {} },
          { course: 'C8', synthese: [11, 5, 6, 9, 2, 3, 12], choix: [], notes: [], arrivee: [], rapports: {} },
        ] }] };
        }
      }
    }
    fusionReperesCaptures(cand);
    fusionDeauvilleCaptures(cand);
    fusionCagnesCaptures(cand);
    try { await fusionReunionsManquantes(db, cand, auj); } catch (e) { /* on bascule tel quel */ }
    fusionDeauvilleCaptures(cand);
    fusionCagnesCaptures(cand);
    fusionSecours30_12(cand);
    try { await enrichirCpc(db, cand); } catch (e) { /* on bascule tel quel */ }
    await ecrireContenu(db, 'cpc', cand);
    await ecrireContenu(db, 'cpc-' + auj, cand);
    if (attente) await db.prepare('DELETE FROM contenu WHERE cle = ?').bind('cpc_attente').run();
    return true;
  } catch (e) { return false; }
}
