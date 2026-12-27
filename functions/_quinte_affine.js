// Sélection Quinté affinée (27/12/2026) : rubrique Quinté seulement.
// Bruno l'a dit clairement : le Quinté est une chose, le course par course
// en est une autre. Cette sélection ne lit donc que les données Quinté déjà
// sur le site : sa saisie Quinté du jour demandé (synthèse, TCR, ALGO,
// Pondéré, Perso), les partants de la course Quinté+ du programme, et
// l'historique des Quinté+ détaillés aspirés depuis 2014 (qh_partants,
// quinte = 1). Aucune donnée du fichier course par course n'intervient, et
// rien n'est à redéposer : si la course de demain est saisie ou publiée sur
// le site, la sélection en 8 chevaux sort toute seule.
// Privé administrateur seul, rien de public, aucune promesse : la sélection
// vue avant l'arrivée est gelée, le bilan est compté à part, verdict à
// 200 courses réglées. Si Bruno modifie sa saisie avant le départ, la
// sélection est regelée avant l'arrivée et c'est dit en toutes lettres.
import { lireContenu } from './_auth.js';
import { memeHippo } from './_pmu.js';
import { enrichirQuinte, isoDe } from './_quinte.js';
import { completerCalculQuinte, classementCommunQuinte, listerQuinteTelephone } from './_quinte_calcul.js';
import { noterChevalCpc, terrainCat } from './_cpc_affine.js';

export const REGLAGE_QUINTE_AFFINE = 'quinte-v1-27-12-2026';
export const PRIORITES_QUINTE_AFFINE = [
  '1. Historique du cheval dans les Quinté+ depuis 2014 : courses dans les 3 et victoires',
  '2. Ta synthèse Quinté : rang du cheval dans ton classement',
  '3. Driver / jockey : déjà gagnant ou placé avec lui dans un Quinté+, ou jamais',
  '4. Forme récente : musique et carrière en secours',
  '5. Ferrure / déferrage : déjà gagnant ou placé ainsi dans un Quinté+, déferré des 4',
  '6. Hippodrome du jour : déjà gagnant ou placé ici dans un Quinté+, ou jamais',
  '7. Distance proche de celle du jour',
  '8. Terrain, corde au galop et recul au trot',
];
const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const uniq = (a) => [...new Set(a)];

// La saisie Quinté du jour demandé, depuis les données Quinté du site
// seulement : saisie téléphone, journée en attente ou publiée, ou saisie
// privée déjà enrichie. Jamais le course par course.
async function saisieQuinteDuJour(db, jour) {
  try {
    const tel = (await listerQuinteTelephone(db)).find((c) => c.date === jour);
    if (tel && tel.d) return { d: tel.d, etat: tel.etat };
  } catch (e) { /* pas de saisie téléphone */ }
  for (const cle of ['quinte_attente', 'quinte-' + jour, 'quinte']) {
    try {
      const d = await lireContenu(db, cle);
      if (d && isoDe(d.date) === jour) return { d, etat: cle === 'quinte_attente' ? 'attente' : 'publie' };
    } catch (e) { /* clé absente */ }
  }
  try {
    const r = await db.prepare('SELECT data FROM quinte_prive WHERE date = ?').bind(jour).first();
    const prive = r ? JSON.parse(r.data) : null;
    if (prive && prive.saisie) return { d: prive.saisie, etat: 'enregistre' };
  } catch (e) { /* pas encore de saisie privée */ }
  return null;
}

// Partants de la course Quinté+ du jour demandé (noms, driver/jockey,
// ferrure, corde, recul, musique, carrière) : déjà enrichis sur le site si
// la course a été publiée, sinon lus au programme Quinté+ du jour.
async function partantsQuinteDuJour(db, jour, d) {
  try {
    const r = await db.prepare('SELECT data FROM quinte_prive WHERE date = ?').bind(jour).first();
    const prive = r ? JSON.parse(r.data) : null;
    if (prive && prive.course && (prive.chevaux || []).some((x) => x.nom)) {
      return { course: prive.course, chevaux: prive.chevaux };
    }
  } catch (e) { /* pas encore enrichi */ }
  try {
    const copie = JSON.parse(JSON.stringify(d));
    const { prive } = await enrichirQuinte(db, copie);
    if (prive && prive.course) return { course: prive.course, chevaux: prive.chevaux || [] };
  } catch (e) { /* programme pas encore là */ }
  return { course: null, chevaux: [] };
}

// Ce que l'historique des Quinté+ connaît des chevaux cités, avant le jour
// demandé uniquement. Données Quinté seulement (quinte = 1) : le course par
// course ne nourrit pas cette sélection.
async function historiqueQuinteChevaux(db, jour, hippo, chevaux) {
  const parNum = {};
  const noms = [...new Set(chevaux.filter((x) => x.nom).map((x) => x.nom.toUpperCase()))];
  if (!noms.length) return parNum;
  const marques = noms.map(() => '?').join(',');
  let lignes = [];
  try {
    lignes = ((await db.prepare(
      `SELECT UPPER(p.nom) AS nom, c.hippo, c.dist, c.terrain, p.monte AS monteNom,
         p.fer, p.corde AS cordePlace,
         COUNT(*) AS courses,
         SUM(CASE WHEN p.place = 1 THEN 1 ELSE 0 END) AS victoires,
         SUM(CASE WHEN p.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS top3
       FROM qh_partants p JOIN qh_courses c
         ON c.jour = p.jour AND c.reunion = p.reunion AND c.course = p.course
       WHERE c.quinte = 1 AND UPPER(p.nom) IN (${marques}) AND p.jour < ? AND p.np = 0
       GROUP BY UPPER(p.nom), c.hippo, c.dist, c.terrain, p.monte, p.fer, p.corde`)
      .bind(...noms, jour).all()).results) || [];
  } catch (e) { lignes = []; }
  const tranche = (corde) => (!corde ? 0 : corde <= 3 ? 1 : corde <= 6 ? 2 : 3);
  for (const x of chevaux) {
    const h = { courses: 0, victoires: 0, top3: 0,
      monteCourses: 0, monteTop3: 0, monteGagne: false,
      ferCourses: 0, ferTop3: 0, ferGagne: false,
      hippoCourses: 0, hippoTop3: 0, hippoVictoires: 0,
      distCourses: 0, distTop3: 0, terrainCourses: 0, terrainTop3: 0,
      cordeCourses: 0, cordeTop3: 0 };
    for (const l of lignes.filter((y) => x.nom && y.nom === x.nom.toUpperCase())) {
      h.courses += l.courses; h.victoires += l.victoires; h.top3 += l.top3;
      if (x.monte && l.monteNom && l.monteNom.toUpperCase() === x.monte.toUpperCase()) {
        h.monteCourses += l.courses; h.monteTop3 += l.top3;
        if (l.victoires) h.monteGagne = true;
      }
      if (x.fer && l.fer === x.fer) {
        h.ferCourses += l.courses; h.ferTop3 += l.top3;
        if (l.victoires) h.ferGagne = true;
      }
      if (hippo && memeHippo(l.hippo, hippo)) {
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
    parNum[x.n] = h;
  }
  return parNum;
}

async function prepFigeQuinte(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS quinte_affine_figee (
    jour TEXT PRIMARY KEY, synthese TEXT, affinee TEXT, reglage TEXT,
    figee_le INTEGER, arrivee TEXT)`).run();
}
async function bilanQuinteAffine(db) {
  const out = { reglees: 0, enAttente: 0, gagnantDans8: 0, dansLes3: 0, dansLes5: 0 };
  try {
    const r = await db.prepare('SELECT affinee, arrivee, reglage FROM quinte_affine_figee').all();
    for (const l of (r && r.results) || []) {
      if (l.reglage !== REGLAGE_QUINTE_AFFINE) continue;
      const arr = nums(JSON.parse(l.arrivee || '[]'));
      if (arr.length < 3) { out.enAttente++; continue; }
      const sel = nums(JSON.parse(l.affinee || '[]')).slice(0, 8);
      out.reglees++;
      if (sel.includes(arr[0])) out.gagnantDans8++;
      out.dansLes3 += sel.filter((n) => arr.slice(0, 3).includes(n)).length;
      out.dansLes5 += sel.filter((n) => arr.slice(0, 5).includes(n)).length;
    }
  } catch (e) { /* rien de gelé pour l'instant */ }
  return out;
}

// Sélection Quinté affinée du jour demandé, en 8 chevaux, calculée
// uniquement avec les données Quinté du site.
export async function selectionQuinteAffine(db, jour) {
  const jourFr = jour.split('-').reverse().join('/');
  const saisie = await saisieQuinteDuJour(db, jour);
  if (!saisie) {
    return { ok: true, jour, selection: [], synthese: [], priorites: PRIORITES_QUINTE_AFFINE,
      reglage: REGLAGE_QUINTE_AFFINE, bilan: await bilanQuinteAffine(db).catch(() => null),
      message: 'Ta course Quinté du ' + jourFr + ' n’est pas encore saisie sur le site. ' +
        'Saisis-la dans le Quinté téléphone ou dépose ton fichier Quinté : ta sélection en 8 chevaux ' +
        'sortira ici toute seule, avec les seules données Quinté du site.' };
  }
  const d = completerCalculQuinte(JSON.parse(JSON.stringify(saisie.d)));
  const synthese = uniq(nums(d.synthese));
  const commun = classementCommunQuinte(d);
  const tcr = nums(d.approches && d.approches.TCR && d.approches.TCR.selection);
  const algo = nums(d.approches && d.approches.ALGO && d.approches.ALGO.selection);
  const { course, chevaux } = await partantsQuinteDuJour(db, jour, d);
  const parNum = new Map(chevaux.map((x) => [x.n, x]));
  const nonPartants = new Set([
    ...nums(d.calcul && d.calcul.nonPartants),
    ...chevaux.filter((x) => x.np).map((x) => x.n),
  ]);
  const cites = uniq([...synthese, ...commun, ...tcr, ...algo,
    ...nums(d.perso), ...nums(d.pondere),
    ...nums(d.lignes && d.lignes.A), ...nums(d.lignes && d.lignes.B),
    ...nums(d.lignes && d.lignes.C), ...nums(d.lignes && d.lignes.D)])
    .filter((n) => !nonPartants.has(n));
  const discBrute = (course && course.discipline) || d.discipline || '';
  const disc = /ATTELE|MONTE|trot/i.test(discBrute) ? 'Trot'
    : /HAIE|STEEPLE|CROSS|obstacle/i.test(discBrute) ? 'Obstacle' : 'Plat';
  // Terrain du jour (galop/haies) si la course Quinté+ du jour est déjà
  // enregistrée dans l'historique Quinté.
  let terrainJour = '';
  try {
    const r = await db.prepare('SELECT terrain FROM qh_courses WHERE jour = ? AND quinte = 1 LIMIT 1')
      .bind(jour).first();
    terrainJour = (r && r.terrain) || '';
  } catch (e) { terrainJour = ''; }
  const aNoter = cites.map((n) => {
    const e = parNum.get(n) || {};
    return { n, nom: e.nom || '', monte: e.monte || '', fer: e.fer || '',
      corde: e.corde || null, dist: (course && course.distance) || null,
      terrain: terrainCat(terrainJour), e };
  });
  const hist = await historiqueQuinteChevaux(db, jour, course && course.hippo, aNoter);
  const classee = aNoter.map((x) => {
    const rangSynthese = synthese.indexOf(x.n) + 1 || null;
    const rangCommun = commun.indexOf(x.n) + 1 || null;
    const note = noterChevalCpc({
      rangSynthese: rangSynthese || rangCommun || 9,
      rangA: tcr.indexOf(x.n) + 1 || 0, rangB: algo.indexOf(x.n) + 1 || 0,
      coeur: false, disc, fer: x.fer, corde: x.corde,
      recul: x.e.recul || 0, terrainCat: x.terrain,
      musique: x.e.musique || '',
      carriere: { courses: x.e.courses || 0, victoires: x.e.victoires || 0, places: x.e.places || 0 },
      hist: hist[x.n] || {},
    });
    const raisons = note.raisons.map((r) => r
      .replace(/^synthèse n°\d+/, rangSynthese ? 'synthèse n°' + rangSynthese
        : 'hors de ta synthèse' + (rangCommun ? ', classement commun n°' + rangCommun : ''))
      .replace('cité par tes deux classements', 'cité par ton TCR et ton ALGO')
      .replace('premier d’un classement', 'premier de ton TCR ou de ton ALGO')
      .replace('deuxième d’un classement', 'deuxième de ton TCR ou de ton ALGO')
      .replace('(historique)', '(historique Quinté+)')
      .replace('(historique, peu de courses connues)', '(historique Quinté+, peu de courses connues)'));
    return { n: x.n, nom: x.nom, monte: x.monte, fer: x.fer, corde: x.corde,
      cote: x.e.cote || null, rangSynthese, rangCommun,
      histCourses: (hist[x.n] || {}).courses || 0,
      carriereCourses: x.e.courses || 0, pts: note.pts, raisons };
  }).sort((a, b) => b.pts - a.pts ||
    (a.rangSynthese || a.rangCommun || 99) - (b.rangSynthese || b.rangCommun || 99) || a.n - b.n);
  classee.forEach((x, i) => {
    x.rangAffine = i + 1;
    x.mouvement = x.rangSynthese ? x.rangSynthese - x.rangAffine : null;
  });
  const selection = classee.slice(0, 8);
  const nomsConnus = selection.some((x) => x.nom);
  // Gel avant l'arrivée, seulement quand les partants sont connus (sinon ce
  // ne serait que la synthèse recopiée). Saisie modifiée avant le départ :
  // regelée avant l'arrivée, en toute transparence.
  let arrivee = nums(d.arrivee);
  if (arrivee.length < 3) {
    try {
      const r = await db.prepare('SELECT arrivee FROM qh_courses WHERE jour = ? AND quinte = 1 LIMIT 1')
        .bind(jour).first();
      arrivee = nums(JSON.parse((r && r.arrivee) || '[]'));
    } catch (e) { /* arrivée pas encore connue */ }
  }
  let figee = null;
  try {
    await prepFigeQuinte(db);
    const r = await db.prepare('SELECT * FROM quinte_affine_figee WHERE jour = ?').bind(jour).first();
    figee = r || null;
    const syntheseTxt = JSON.stringify(synthese);
    if (nomsConnus && arrivee.length < 3 &&
        (!figee || figee.reglage !== REGLAGE_QUINTE_AFFINE || figee.synthese !== syntheseTxt)) {
      figee = { jour, synthese: syntheseTxt, affinee: JSON.stringify(selection.map((x) => x.n)),
        reglage: REGLAGE_QUINTE_AFFINE, figee_le: Date.now(), arrivee: null };
      await db.prepare(`INSERT INTO quinte_affine_figee (jour, synthese, affinee, reglage, figee_le)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(jour) DO UPDATE SET synthese = excluded.synthese, affinee = excluded.affinee,
          reglage = excluded.reglage, figee_le = excluded.figee_le
          WHERE quinte_affine_figee.arrivee IS NULL`)
        .bind(jour, figee.synthese, figee.affinee, figee.reglage, figee.figee_le).run();
    }
    if (figee && arrivee.length >= 3 && !figee.arrivee) {
      figee.arrivee = JSON.stringify(arrivee.slice(0, 8));
      await db.prepare('UPDATE quinte_affine_figee SET arrivee = ? WHERE jour = ?')
        .bind(figee.arrivee, jour).run();
    }
  } catch (e) { figee = figee || null; }
  return { ok: true, jour, etat: saisie.etat,
    hippo: (course && course.hippo) || '', prix: (course && course.libelle) || '',
    heure: (course && course.heure) || null, terrain: terrainJour,
    synthese: synthese.slice(0, 8).map((n) => ({ n, nom: (parNum.get(n) || {}).nom || '' })),
    selection, classee,
    histConnu: { chevaux: selection.filter((x) => x.histCourses > 0).length,
      cites: selection.length,
      courses: selection.reduce((s, x) => s + (x.histCourses || 0), 0) },
    priorites: PRIORITES_QUINTE_AFFINE, reglage: REGLAGE_QUINTE_AFFINE,
    figee: figee ? { le: figee.figee_le, affinee: nums(JSON.parse(figee.affinee || '[]')) } : null,
    arrivee: arrivee.slice(0, 8),
    bilan: await bilanQuinteAffine(db).catch(() => null),
    message: nomsConnus ? '' :
      'Les partants de ta course Quinté du ' + jourFr + ' ne sont pas encore connus du site : ' +
      'pour l’instant, la sélection ci-dessous suit ta synthèse. Dès que le programme Quinté+ du jour ' +
      'sera là, elle sera calculée avec l’historique des Quinté+ depuis 2014, sans rien redéposer.' };
}
