import { json, initDb, currentUser, noDb, lireContenu } from '../../_auth.js';
import { BASE, cache, get, memeHippo, trouverReunion, arriveeDe } from '../../_pmu.js';
import { bilanCpc } from '../../_cpc.js';
import { selectionAffinee } from '../../_cpc_affine.js';
import { prepQuinteHisto, etatQuinteHisto, terrainDe, jourParis } from '../../_quinte_histo.js';
import { decisionDuJour } from '../../_banc_decision.js';

// Interface privée course par course historique (27/12/2026) : administrateur
// seul. Même idée que le Quinté historique privé, pour le course par course :
// les courses déjà enregistrées (archive du fichier + synthèses publiées)
// croisées avec l'historique aspiré depuis 2014, et un test du jour
// (Vincennes par défaut) comparant, course par course :
// synthèse publiée · sélection du banc d'essai · sélection affinée historique.
// Rien de public, aucun nom de source, la synthèse publique n'est pas touchée.
async function admin(request, env) {
  if (!env.DB) return null;
  await initDb(env.DB); await prepQuinteHisto(env.DB);
  const u = await currentUser(env.DB, request);
  return u && u.role === 'admin' ? u : null;
}
const refus = () => json({ erreur: 'Réservé à l’administrateur.' }, 403);
const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '');
const pmuDate = (iso) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
const numCourse = (c) => parseInt(String(c || '').replace(/\D/g, ''), 10) || 0;

async function cpcDuJour(db, jour) {
  for (const cle of ['cpc-' + jour, 'cpc', 'cpc_attente']) {
    try {
      const d = await lireContenu(db, cle);
      if (d && Array.isArray(d.reunions) && isoDe(d.date) === jour) return d;
    } catch (e) { /* clé absente */ }
  }
  return null;
}

// Ce que l'historique détaillé (qh_partants, Quinté+ et courses cliquées)
// connaît des chevaux cités, avant le jour du test uniquement.
async function historiqueChevaux(db, jour, hippo, reunion) {
  const parNum = {};
  const chevaux = [];
  for (const c of reunion.courses || []) {
    for (const e of ((c.enrichissement && c.enrichissement.chevaux) || [])) {
      if (e.nom) chevaux.push({ course: numCourse(c.course), n: e.n, nom: e.nom, monte: e.monte || '', fer: e.fer || '' });
    }
  }
  const noms = [...new Set(chevaux.map((x) => x.nom.toUpperCase()))];
  if (!noms.length) return parNum;
  const marques = noms.map(() => '?').join(',');
  let lignes = [];
  try {
    lignes = ((await db.prepare(
      `SELECT UPPER(p.nom) AS nom, c.hippo, p.monte, p.fer,
         COUNT(*) AS courses,
         SUM(CASE WHEN p.place = 1 THEN 1 ELSE 0 END) AS victoires,
         SUM(CASE WHEN p.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS top3
       FROM qh_partants p JOIN qh_courses c
         ON c.jour = p.jour AND c.reunion = p.reunion AND c.course = p.course
       WHERE UPPER(p.nom) IN (${marques}) AND p.jour < ? AND p.np = 0
       GROUP BY UPPER(p.nom), c.hippo, p.monte, p.fer`).bind(...noms, jour).all()).results) || [];
  } catch (e) { lignes = []; }
  for (const x of chevaux) {
    const h = { courses: 0, victoires: 0, top3: 0, monteGagne: false, ferGagne: false, hippoTop3: 0 };
    for (const l of lignes.filter((y) => y.nom === x.nom.toUpperCase())) {
      h.courses += l.courses; h.victoires += l.victoires; h.top3 += l.top3;
      if (l.victoires && x.monte && l.monte && l.monte.toUpperCase() === x.monte.toUpperCase()) h.monteGagne = true;
      if (l.victoires && x.fer && l.fer === x.fer) h.ferGagne = true;
      if (memeHippo(l.hippo, hippo)) h.hippoTop3 += l.top3;
    }
    (parNum[x.course] = parNum[x.course] || {})[x.n] = h;
  }
  return parNum;
}

const bilan3 = (sel, arrivee) => {
  if (!arrivee || arrivee.length < 3 || !sel.length) return null;
  const top3 = sel.slice(0, 3), arr3 = arrivee.slice(0, 3);
  return { gagnantDans3: top3.includes(arrivee[0]), dans3: top3.filter((n) => arr3.includes(n)).length };
};

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  if (!(await admin(request, env))) return refus();
  const db = env.DB, u = new URL(request.url), vue = u.searchParams.get('vue') || 'test';

  if (vue === 'etat') {
    const [archive, histo] = await Promise.all([
      bilanCpc(db).catch(() => null),
      etatQuinteHisto(db).catch(() => null),
    ]);
    return json({ ok: true, archive, histo: histo && {
      courses: histo.courses, quintes: histo.quintes, partants: histo.partants,
      curseur: histo.curseur, joursFaits: histo.joursFaits, totalJours: histo.totalJours,
      avecFerrure: histo.avecFerrure, avecCorde: histo.avecCorde, avecTerrain: histo.avecTerrain,
    } });
  }

  if (vue === 'test') {
    const jour = /^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get('jour') || '')
      ? u.searchParams.get('jour') : jourParis(0);
    const hippo = String(u.searchParams.get('hippo') || 'Vincennes').slice(0, 40);
    const d = await cpcDuJour(db, jour);
    if (!d) return json({ ok: true, jour, hippo, courses: [],
      message: 'Pas de course par course publié pour ce jour. Publie ton fichier comme d’habitude, le test se fera tout seul.' });
    const reunion = (d.reunions || []).find((re) => memeHippo(re.hippodrome || re.brut, hippo));
    if (!reunion) return json({ ok: true, jour, hippo, courses: [],
      reunions: (d.reunions || []).map((re) => re.hippodrome || re.brut),
      message: 'Cette réunion n’est pas dans ton course par course du jour.' });

    // programme PMU du jour : arrivées, prix, terrain (galop/haies)
    let pmu = new Map();
    try {
      const prog = await cache(db, 'prog-' + pmuDate(jour), 120, () => get(`${BASE}/${pmuDate(jour)}`));
      const reu = trouverReunion((prog && prog.programme && prog.programme.reunions) || [],
        reunion.hippodrome || reunion.brut, reunion.nom);
      for (const c of (reu && reu.courses) || []) {
        pmu.set(c.numOrdre, { prix: c.libelle || '', heure: c.heureDepart || null,
          arrivee: arriveeDe(c), ...terrainDe(c) });
      }
    } catch (e) { pmu = new Map(); }

    // sélection du banc d'essai (décisionnelle), pour comparer
    let banc = new Map();
    try {
      const dec = await decisionDuJour(db, jour, d);
      for (const c of dec.courses || []) {
        if (memeHippo(c.hippo, hippo)) banc.set(c.course, c);
      }
    } catch (e) { banc = new Map(); }

    const hist = await historiqueChevaux(db, jour, hippo, reunion);
    const courses = (reunion.courses || []).map((c) => {
      const num = numCourse(c.course);
      const p = pmu.get(num) || {};
      const enrich = new Map(((c.enrichissement && c.enrichissement.chevaux) || []).map((x) => [x.n, x]));
      const synthese = nums(c.synthese).map((n) => ({ n, nom: (enrich.get(n) || {}).nom || '' }));
      const affinee = selectionAffinee(c, hist[num] || {});
      const b = banc.get(num);
      const bancSel = ((b && (b.selection.length ? b.selection : b.selectionActuelle)) || [])
        .map((x) => ({ n: x.n, nom: x.nom || (enrich.get(x.n) || {}).nom || '', signaux: x.signaux || [] }));
      let arrivee = nums((c.resultat && c.resultat.arrivee) || c.arrivee);
      if (arrivee.length < 3) arrivee = nums(p.arrivee);
      if (arrivee.length < 3 && b) arrivee = nums(b.arrivee);
      return {
        course: num, prix: p.prix || (c.enrichissement && c.enrichissement.course && c.enrichissement.course.libelle) || '',
        heure: p.heure || (c.enrichissement && c.enrichissement.course && c.enrichissement.course.heure) || null,
        terrain: p.terrain || '', piste: p.piste || '',
        synthese, affinee, banc: bancSel, bancStatut: b ? b.statut : null,
        arrivee: arrivee.slice(0, 5),
        verdict: arrivee.length >= 3 ? {
          synthese: bilan3(synthese.map((x) => x.n), arrivee),
          banc: bilan3(bancSel.map((x) => x.n), arrivee),
          affinee: bilan3(affinee.map((x) => x.n), arrivee),
        } : null,
      };
    }).sort((a, b) => a.course - b.course);

    const finies = courses.filter((c) => c.verdict);
    const total = (cle) => finies.reduce((s, c) => s + ((c.verdict[cle] && c.verdict[cle].gagnantDans3) ? 1 : 0), 0);
    const total3 = (cle) => finies.reduce((s, c) => s + ((c.verdict[cle] && c.verdict[cle].dans3) || 0), 0);
    return json({ ok: true, jour, hippo: reunion.hippodrome || reunion.brut, courses,
      bilan: { finies: finies.length, total: courses.length,
        synthese: { gagnantDans3: total('synthese'), dans3: total3('synthese') },
        banc: { gagnantDans3: total('banc'), dans3: total3('banc') },
        affinee: { gagnantDans3: total('affinee'), dans3: total3('affinee') } } });
  }
  return json({ erreur: 'Vue inconnue.' }, 400);
}
