import { json, initDb, currentUser, noDb, lireContenu } from '../../_auth.js';
import { BASE, cache, get, memeHippo, trouverReunion, arriveeDe } from '../../_pmu.js';
import { bilanCpc } from '../../_cpc.js';
import { selectionAffinee, terrainCat, REGLAGE_AFFINE, PRIORITES_AFFINE } from '../../_cpc_affine.js';
import { prepQuinteHisto, etatQuinteHisto, terrainDe, jourParis } from '../../_quinte_histo.js';
import { decisionDuJour } from '../../_banc_decision.js';
import { slug } from '../../_annuaire.js';

// Interface privée course par course historique (27/12/2026) : administrateur
// seul. Même idée que le Quinté historique privé, pour le course par course :
// les courses déjà enregistrées (archive du fichier + synthèses publiées)
// croisées avec l'historique aspiré depuis 2014, et un test du jour
// (Vincennes par défaut) comparant, course par course :
// synthèse publiée · sélection du banc d'essai · sélection affinée historique
// (affinage course par course en 5 chevaux ; la sélection Quinté en
// 8 chevaux est séparée, dans la rubrique Quinté, données Quinté seulement).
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
  for (const cle of ['cpc_prive-' + jour, 'cpc-' + jour, 'cpc', 'cpc_attente']) {
    try {
      const d = await lireContenu(db, cle);
      if (d && Array.isArray(d.reunions) && isoDe(d.date) === jour) return d;
    } catch (e) { /* clé absente */ }
  }
  return null;
}

// Ce que l'historique détaillé connaît des chevaux cités, avant le jour du
// test uniquement. Réglage v3 (27/12/2026) : TOUTES les courses récentes
// enregistrées (an_partants : partants, places, ferrure, driver/jockey,
// hippodrome, distance, terrain) + les anciens Quinté+ détaillés
// (qh_partants) d'avant cette période, sans doublon. La v2 ne lisait que
// les Quinté+ : la plupart des chevaux n'avaient aucun historique connu et
// l'affinée recopiait la synthèse (constat de Bruno).
async function historiqueChevaux(db, jour, hippo, reunion, contexteParCourse) {
  const parNum = {};
  const chevaux = [];
  for (const c of reunion.courses || []) {
    for (const e of ((c.enrichissement && c.enrichissement.chevaux) || [])) {
      if (e.nom) chevaux.push({ course: numCourse(c.course), n: e.n, nom: e.nom, monte: e.monte || '', fer: e.fer || '',
        corde: e.corde || null,
        dist: (c.enrichissement && c.enrichissement.course && c.enrichissement.course.distance) || null,
        terrain: terrainCat((contexteParCourse && contexteParCourse[numCourse(c.course)] || {}).terrain) });
    }
  }
  const noms = [...new Set(chevaux.map((x) => x.nom.toUpperCase()))];
  if (!noms.length) return parNum;
  const marques = noms.map(() => '?').join(',');
  let lignes = [];
  // 1) Toutes les courses récentes enregistrées (annuaire des partants).
  let debutRecent = null;
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS an_part_cheval ON an_partants (cheval, jour)').run();
    const m = await db.prepare('SELECT MIN(jour) AS d FROM an_partants').first();
    debutRecent = (m && m.d) || null;
    lignes.push(...(((await db.prepare(
      `SELECT UPPER(cheval) AS nom, hippo, dist, piste AS terrain, monte AS monteId,
         NULL AS monteNom, fer, NULL AS cordePlace,
         COUNT(*) AS courses,
         SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) AS victoires,
         SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS top3
       FROM an_partants
       WHERE UPPER(cheval) IN (${marques}) AND jour < ? AND place IS NOT NULL
       GROUP BY UPPER(cheval), hippo, dist, piste, monte, fer`).bind(...noms, jour).all()).results) || []));
  } catch (e) { /* annuaire pas encore là : le secours carrière/musique prendra le relais */ }
  // 2) Anciens Quinté+ détaillés, seulement avant la période récente
  // (sinon la même course serait comptée deux fois).
  try {
    lignes.push(...(((await db.prepare(
      `SELECT UPPER(p.nom) AS nom, c.hippo, c.dist, c.terrain, NULL AS monteId,
         p.monte AS monteNom, p.fer, p.corde AS cordePlace,
         COUNT(*) AS courses,
         SUM(CASE WHEN p.place = 1 THEN 1 ELSE 0 END) AS victoires,
         SUM(CASE WHEN p.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS top3
       FROM qh_partants p JOIN qh_courses c
         ON c.jour = p.jour AND c.reunion = p.reunion AND c.course = p.course
       WHERE UPPER(p.nom) IN (${marques}) AND p.jour < ? AND p.np = 0
       GROUP BY UPPER(p.nom), c.hippo, c.dist, c.terrain, p.monte, p.fer, p.corde`)
      .bind(...noms, debutRecent && debutRecent < jour ? debutRecent : jour).all()).results) || []));
  } catch (e) { /* pas d'ancien détail */ }
  for (const x of chevaux) {
    const h = { courses: 0, victoires: 0, top3: 0,
      monteCourses: 0, monteTop3: 0, monteGagne: false,
      ferCourses: 0, ferTop3: 0, ferGagne: false,
      hippoCourses: 0, hippoTop3: 0, hippoVictoires: 0,
      distCourses: 0, distTop3: 0, terrainCourses: 0, terrainTop3: 0,
      cordeCourses: 0, cordeTop3: 0 };
    const tranche = (corde) => (!corde ? 0 : corde <= 3 ? 1 : corde <= 6 ? 2 : 3);
    for (const l of lignes.filter((y) => y.nom === x.nom.toUpperCase())) {
      h.courses += l.courses; h.victoires += l.victoires; h.top3 += l.top3;
      if (x.monte && ((l.monteId && l.monteId === slug('jockey', x.monte)) ||
          (l.monteNom && l.monteNom.toUpperCase() === x.monte.toUpperCase()))) {
        h.monteCourses += l.courses; h.monteTop3 += l.top3;
        if (l.victoires) h.monteGagne = true;
      }
      if (x.fer && l.fer === x.fer) {
        h.ferCourses += l.courses; h.ferTop3 += l.top3;
        if (l.victoires) h.ferGagne = true;
      }
      if (memeHippo(l.hippo, hippo)) {
        h.hippoCourses += l.courses; h.hippoTop3 += l.top3; h.hippoVictoires += l.victoires;
      }
      if (x.dist && l.dist && Math.abs(l.dist - x.dist) <= 200) {
        h.distCourses += l.courses; h.distTop3 += l.top3;
      }
      if (x.terrain && terrainCat(l.terrain) === x.terrain) {
        h.terrainCourses += l.courses; h.terrainTop3 += l.top3;
      }
      if (x.corde && l.cordePlace && tranche(l.cordePlace) === tranche(x.corde)) {
        h.cordeCourses += l.courses; h.cordeTop3 += l.top3;
      }
    }
    (parNum[x.course] = parNum[x.course] || {})[x.n] = h;
  }
  return parNum;
}

const bilanSel = (sel, arrivee, taille) => {
  if (!arrivee || arrivee.length < 3 || !sel.length) return null;
  const t = taille || 3;
  const top = sel.slice(0, t), arr = arrivee.slice(0, t);
  const top3 = sel.slice(0, 3), arr3 = arrivee.slice(0, 3);
  return { taille: t, gagnantDans: top.includes(arrivee[0]),
    dans: top.filter((n) => arr.includes(n)).length,
    dansLes3: top.filter((n) => arr3.includes(n)).length,
    dansLes5: top.filter((n) => arrivee.slice(0, 5).includes(n)).length,
    gagnantDans3: top3.includes(arrivee[0]),
    dans3: top3.filter((n) => arr3.includes(n)).length };
};
const bilan3 = (sel, arrivee) => bilanSel(sel, arrivee, 3);


// Comparaison gelée (réglage v2, 27/12/2026) : la première fois qu'une course
// est vue AVANT son arrivée, synthèse, banc et affinée sont figés tels quels.
// Après l'arrivée, on ne crée rien rétroactivement et on ne retouche jamais
// une sélection gelée : seul le résultat vient s'y ajouter. Verdict à 200.
async function prepFige(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS cpc_affine_figee (
    jour TEXT NOT NULL, hippo TEXT NOT NULL, course INTEGER NOT NULL,
    synthese TEXT, banc TEXT, affinee TEXT, reglage TEXT,
    figee_le INTEGER, arrivee TEXT, taille INTEGER,
    PRIMARY KEY (jour, hippo, course))`).run();
  // taille de l'affinée gelée : 8 sur la course Quinté, 5 sur les autres
  // courses du course par course (Bruno, 27/12/2026). Les lignes gelées
  // avant gardent leur taille — on ne réécrit pas le passé. La colonne
  // quinte distingue les deux bilans (les anciennes lignes en 8, gelées
  // partout, ne sont pas comptées comme Quinté).
  try { await db.prepare('ALTER TABLE cpc_affine_figee ADD COLUMN taille INTEGER').run(); } catch (e) { /* déjà là */ }
  try { await db.prepare('ALTER TABLE cpc_affine_figee ADD COLUMN quinte INTEGER').run(); } catch (e) { /* déjà là */ }
}
async function figeesDuJour(db, jour, hippo) {
  const m = new Map();
  try {
    const r = await db.prepare('SELECT * FROM cpc_affine_figee WHERE jour = ?').bind(jour).all();
    for (const l of (r && r.results) || []) if (memeHippo(l.hippo, hippo)) m.set(l.course, l);
  } catch (e) { /* table pas encore là */ }
  return m;
}
async function bilanFige(db) {
  const out = { reglees: 0, enAttente: 0, anciensReglages: 0, synthese: { gagnantDans3: 0, dans3: 0 },
    banc: { gagnantDans3: 0, dans3: 0 }, affinee: { gagnantDans3: 0, dans3: 0 },
    affineeQuinte8: { reglees: 0, gagnantDans8: 0, dansLes3: 0, dansLes5: 0 },
    affineeCpc5: { reglees: 0, gagnantDans5: 0, dansLes3: 0, dansLes5: 0 } };
  try {
    const r = await db.prepare('SELECT synthese, banc, affinee, arrivee, reglage, taille, quinte FROM cpc_affine_figee').all();
    for (const l of (r && r.results) || []) {
      // Seul le réglage en cours compte pour le verdict à 200 ; les courses
      // gelées sous un ancien réglage (source incomplète) sont hors bilan.
      if (l.reglage !== REGLAGE_AFFINE) { out.anciensReglages++; continue; }
      const arr = nums(JSON.parse(l.arrivee || '[]'));
      if (arr.length < 3) { out.enAttente++; continue; }
      out.reglees++;
      for (const cle of ['synthese', 'banc', 'affinee']) {
        const b = bilan3(nums(JSON.parse(l[cle] || '[]')), arr);
        if (b) { if (b.gagnantDans3) out[cle].gagnantDans3++; out[cle].dans3 += b.dans3; }
      }
      // Deux bilans séparés (Bruno, 27/12/2026) : Quinté gelé en 8,
      // course par course gelé en 5. Les anciennes lignes (taille 3, ou 8
      // partout sans marque Quinté) ne comptent dans aucun des deux.
      if (l.quinte === 1 && l.taille === 8) {
        const b = bilanSel(nums(JSON.parse(l.affinee || '[]')), arr, 8);
        if (b) { out.affineeQuinte8.reglees++;
          if (b.gagnantDans) out.affineeQuinte8.gagnantDans8++;
          out.affineeQuinte8.dansLes3 += b.dansLes3; out.affineeQuinte8.dansLes5 += b.dansLes5; }
      }
      if (l.taille === 5) {
        const b = bilanSel(nums(JSON.parse(l.affinee || '[]')), arr, 5);
        if (b) { out.affineeCpc5.reglees++;
          if (b.gagnantDans) out.affineeCpc5.gagnantDans5++;
          out.affineeCpc5.dansLes3 += b.dansLes3; out.affineeCpc5.dansLes5 += b.dansLes5; }
      }
    }
  } catch (e) { /* rien de gelé pour l'instant */ }
  return out;
}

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
    if (!d) return json({ ok: true, jour, hippo, courses: [], priorites: PRIORITES_AFFINE,
      message: 'Ton fichier n’est pas encore absorbé pour ce jour. Dépose-le dans l’Administration : aujourd’hui et demain sont enregistrés en privé tout seuls, et la sélection affinée course par course en 5 chevaux sort ici sans publier. La sélection Quinté en 8 chevaux, elle, est dans « Mon Quinté », avec les seules données Quinté.' });
    // Hippodrome demandé absent ce jour-là (ex. Vincennes demain) : on montre
    // automatiquement la première réunion du fichier, au lieu de rien.
    let reunion = (d.reunions || []).find((re) => memeHippo(re.hippodrome || re.brut, hippo));
    let hippoAuto = false;
    if (!reunion && (d.reunions || []).length) { reunion = d.reunions[0]; hippoAuto = true; }
    if (!reunion) return json({ ok: true, jour, hippo, courses: [], priorites: PRIORITES_AFFINE,
      message: 'Aucune réunion dans ton course par course du jour.' });

    // programme PMU du jour : arrivées, prix, terrain (galop/haies)
    let pmu = new Map();
    try {
      const prog = await cache(db, 'prog-' + pmuDate(jour), 120, () => get(`${BASE}/${pmuDate(jour)}`));
      const reu = trouverReunion((prog && prog.programme && prog.programme.reunions) || [],
        reunion.hippodrome || reunion.brut, reunion.nom);
      for (const c of (reu && reu.courses) || []) {
        pmu.set(c.numOrdre, { prix: c.libelle || '', heure: c.heureDepart || null,
          quinte: (c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS'),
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

    // Secours Quinté+ : l'historique aspiré sait aussi quelle course est le
    // Quinté+ du jour, si le programme PMU ne répond pas.
    const quintesQh = new Set();
    try {
      const r = await db.prepare('SELECT course, hippo FROM qh_courses WHERE jour = ? AND quinte = 1').bind(jour).all();
      for (const l of (r && r.results) || []) if (memeHippo(l.hippo, hippo)) quintesQh.add(l.course);
    } catch (e) { /* historique pas encore aspiré pour ce jour */ }
    const contexte = {};
    for (const [num, p] of pmu) contexte[num] = { terrain: p.terrain || '' };
    const hist = await historiqueChevaux(db, jour, hippo, reunion, contexte);
    await prepFige(db).catch(() => {});
    const figees = await figeesDuJour(db, jour, reunion.hippodrome || reunion.brut);
    const courses = [];
    for (const c of (reunion.courses || [])) {
      const num = numCourse(c.course);
      const p = pmu.get(num) || {};
      const enrich = new Map(((c.enrichissement && c.enrichissement.chevaux) || []).map((x) => [x.n, x]));
      const synthese = nums(c.synthese).map((n) => ({ n, nom: (enrich.get(n) || {}).nom || '' }));
      const affinee = selectionAffinee(c, hist[num] || {}, contexte[num] || {});
      // Séparation nette (Bruno, 27/12/2026) : ici, course par course,
      // l'affinée est en 5 chevaux sur toutes les courses, Quinté+ comprise.
      // La sélection Quinté en 8 chevaux vit dans la rubrique Quinté
      // (« Mon Quinté », données Quinté seulement), pas ici.
      const quinte = !!(p.quinte || quintesQh.has(num));
      let tailleAffinee = 5;
      const b = banc.get(num);
      const bancSel = ((b && (b.selection.length ? b.selection : b.selectionActuelle)) || [])
        .map((x) => ({ n: x.n, nom: x.nom || (enrich.get(x.n) || {}).nom || '', signaux: x.signaux || [] }));
      let arrivee = nums((c.resultat && c.resultat.arrivee) || c.arrivee);
      if (arrivee.length < 3) arrivee = nums(p.arrivee);
      if (arrivee.length < 3 && b) arrivee = nums(b.arrivee);
      // Gel : avant l'arrivée seulement. Exception transparente du
      // 27/12/2026 : une course gelée sous l'ancien réglage (historique
      // incomplet) et pas encore courue est regelée au réglage en cours,
      // toujours avant l'arrivée ; une course déjà courue n'est jamais
      // retouchée et reste hors bilan du nouveau réglage.
      let figee = figees.get(num) || null;
      const aRegeler = figee && !figee.arrivee &&
        (figee.reglage !== REGLAGE_AFFINE || (figee.taille || 3) !== tailleAffinee ||
         (figee.quinte == null || !!figee.quinte !== quinte));
      if ((!figee || aRegeler) && arrivee.length < 3 && affinee.length) {
        const hippoFigee = (figee && figee.hippo) || reunion.hippodrome || reunion.brut;
        figee = { course: num, hippo: hippoFigee, reglage: REGLAGE_AFFINE, figee_le: Date.now(),
          taille: tailleAffinee, quinte: quinte ? 1 : 0,
          synthese: JSON.stringify(synthese.map((x) => x.n)),
          banc: JSON.stringify(bancSel.map((x) => x.n)),
          affinee: JSON.stringify(affinee.map((x) => x.n)), arrivee: null };
        try {
          await db.prepare(`INSERT INTO cpc_affine_figee
            (jour, hippo, course, synthese, banc, affinee, reglage, figee_le, taille, quinte)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(jour, hippo, course) DO UPDATE SET synthese = excluded.synthese,
              banc = excluded.banc, affinee = excluded.affinee, reglage = excluded.reglage,
              figee_le = excluded.figee_le, taille = excluded.taille, quinte = excluded.quinte
              WHERE cpc_affine_figee.arrivee IS NULL`)
            .bind(jour, figee.hippo, num, figee.synthese,
              figee.banc, figee.affinee, figee.reglage, figee.figee_le, figee.taille, figee.quinte).run();
        } catch (e) { figee = null; }
      }
      if (figee && arrivee.length >= 3 && !figee.arrivee) {
        figee.arrivee = JSON.stringify(arrivee.slice(0, 8));
        try {
          await db.prepare('UPDATE cpc_affine_figee SET arrivee = ? WHERE jour = ? AND hippo = ? AND course = ?')
            .bind(figee.arrivee, jour, figee.hippo || reunion.hippodrome || reunion.brut, num).run();
        } catch (e) { /* le bilan cumulé attendra la prochaine visite */ }
      }
      // Verdict sur les sélections gelées quand elles existent, sinon test
      // après coup (affiché comme tel, jamais compté dans le bilan gelé).
      // Une course déjà gelée et courue garde sa taille gelée (passé non
      // réécrit) ; les nouvelles suivent Quinté 8 / course par course 5.
      if (figee && figee.taille) tailleAffinee = figee.taille;
      const selVerdict = figee ? {
        synthese: nums(JSON.parse(figee.synthese || '[]')),
        banc: nums(JSON.parse(figee.banc || '[]')),
        affinee: nums(JSON.parse(figee.affinee || '[]')),
      } : { synthese: synthese.map((x) => x.n), banc: bancSel.map((x) => x.n),
            affinee: affinee.map((x) => x.n) };
      courses.push({
        course: num, prix: p.prix || (c.enrichissement && c.enrichissement.course && c.enrichissement.course.libelle) || '',
        heure: p.heure || (c.enrichissement && c.enrichissement.course && c.enrichissement.course.heure) || null,
        terrain: p.terrain || '', piste: p.piste || '',
        synthese, affinee, quinte, tailleAffinee, banc: bancSel, bancStatut: b ? b.statut : null,
        histConnu: { chevaux: affinee.filter((x) => x.histCourses > 0 || x.carriereCourses >= 3).length,
          cites: affinee.length,
          courses: affinee.reduce((s, x) => s + (x.histCourses || 0), 0) },
        arrivee: arrivee.slice(0, 8),
        figee: figee ? { le: figee.figee_le, reglage: figee.reglage, taille: figee.taille || 3,
          synthese: selVerdict.synthese, banc: selVerdict.banc, affinee: selVerdict.affinee } : null,
        verdict: arrivee.length >= 3 ? {
          synthese: bilan3(selVerdict.synthese, arrivee),
          banc: bilan3(selVerdict.banc, arrivee),
          affinee: bilanSel(selVerdict.affinee, arrivee, tailleAffinee),
        } : null,
      });
    }
    courses.sort((a, b) => a.course - b.course);

    const finies = courses.filter((c) => c.verdict);
    const total = (cle) => finies.reduce((s, c) => s + ((c.verdict[cle] && c.verdict[cle].gagnantDans3) ? 1 : 0), 0);
    const total3 = (cle) => finies.reduce((s, c) => s + ((c.verdict[cle] && c.verdict[cle].dans3) || 0), 0);
    return json({ ok: true, jour, hippo: reunion.hippodrome || reunion.brut, hippoAuto,
      reunions: (d.reunions || []).map((re) => re.hippodrome || re.brut),
      priorites: PRIORITES_AFFINE, courses,
      reglage: REGLAGE_AFFINE, bilanFige: await bilanFige(db),
      bilan: { finies: finies.length, total: courses.length,
        synthese: { gagnantDans3: total('synthese'), dans3: total3('synthese') },
        banc: { gagnantDans3: total('banc'), dans3: total3('banc') },
        affinee: { gagnantDans3: total('affinee'), dans3: total3('affinee') } } });
  }
  return json({ erreur: 'Vue inconnue.' }, 400);
}
