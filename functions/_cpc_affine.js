// Course par course historique privé (27/12/2026, réglage v3) : sélection
// affinée de test. La v1 se calquait sur la synthèse (30/27/24 pts) ; la v2
// resserrait la synthèse mais ne lisait que les Quinté+ détaillés : la plupart
// des chevaux du jour n'avaient aucun historique connu, l'ordre ne bougeait
// pas (constat de Bruno le 27/12, « exactement pareil »).
// Réglage v3, gelé le 27/12/2026 : synthèse resserrée (8 → 3 pts), historique
// dominant lu dans TOUTES les courses récentes enregistrées + les anciens
// Quinté+ détaillés (sans doublon), et en secours la carrière et la musique
// du cheval (connues pour presque tous) — un 4e/5e peut monter dans les 3,
// une base fragile peut en sortir. Les courses gelées v2 déjà courues restent
// hors bilan ; celles pas encore courues sont regelées v3 avant l'arrivée,
// en toute transparence (correction d'une source incomplète, pas un réglage
// après coup sur les résultats).
// Privé administrateur seul : rien ici ne change la synthèse publique,
// aucun nom de source, aucune promesse — un test, mesuré course par course,
// comparaison gelée avant l'arrivée, verdict à 200 courses réglées.
export const REGLAGE_AFFINE = 'v3-27-12-2026';
// Ordre des priorités du calcul (demande de Bruno le 27/12/2026), du plus
// fort au plus faible. Deux affinages (Bruno, 27/12/2026) : Quinté en
// 8 chevaux, course par course en 5 chevaux.
export const PRIORITES_AFFINE = [
  '1. Historique du cheval : courses dans les 3 et victoires depuis 2014',
  '2. Ta synthèse : rang du cheval dans ton classement',
  '3. Driver / jockey : déjà gagnant ou placé avec lui, ou jamais',
  '4. Forme récente : musique et carrière en secours',
  '5. Ferrure / déferrage : déjà gagnant ou placé ainsi, déferré des 4',
  '6. Hippodrome du jour : déjà gagnant ou placé ici, ou jamais',
  '7. Distance proche de celle du jour',
  '8. Terrain, corde au galop et recul au trot',
];
const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);
const r1 = (x) => Math.round(x * 10) / 10;
const signe = (x) => (x > 0 ? '+' : '') + String(r1(x)).replace('.', ',');

// Catégorie de terrain (galop/haies) depuis le libellé PMU, pour comparer
// avec les terrains déjà courus par le cheval.
export function terrainCat(t) {
  const s = String(t || '').toLowerCase();
  if (/très lourd|tres lourd/.test(s)) return 'très lourd';
  if (/lourd/.test(s)) return 'lourd';
  if (/collant/.test(s)) return 'collant';
  if (/souple/.test(s)) return 'souple';
  if (/léger|leger/.test(s)) return 'léger';
  if (/bon/.test(s)) return 'bon';
  if (/ferme/.test(s)) return 'ferme';
  return '';
}

// Taux dans les 3 « prudent » : un petit échantillon ne doit pas écraser tout.
const taux = (top3, courses) => (top3 + 1) / (courses + 4);

// Forme récente depuis la musique PMU (« 1a2a0a3m… ») : les 5 premières
// sorties lisibles (chiffre = place, 0 = au-delà de 9, lettre seule = faute
// ou distancé, comptée hors des 3). Les parenthèses d'année sont ignorées.
export function formeMusique(musique) {
  const s = String(musique || '').replace(/\(\d+\)/g, '');
  const sorties = s.match(/\d[a-z]|[A-Z][a-z]/g) || [];
  const recentes = sorties.slice(0, 5);
  let top3 = 0;
  for (const x of recentes) { const p = parseInt(x, 10); if (p >= 1 && p <= 3) top3++; }
  return { courses: recentes.length, top3 };
}

// Note un cheval cité. hist = ce que l'historique détaillé connaît de lui
// avant le jour du test (peut être vide tant que le rattrapage n'est pas fini).
export function noterChevalCpc(x) {
  let pts = 0; const raisons = [];
  const ajoute = (p, texte) => { if (p) { pts += p; raisons.push(texte + ' (' + signe(p) + ')'); } };
  const r = x.rangSynthese || 9;
  const base = [8, 7, 6, 5, 4.5, 4, 3.5, 3][r - 1] || 3;
  ajoute(base, 'synthèse n°' + r);
  if (x.rangA && x.rangB) ajoute(1, 'cité par tes deux classements');
  const meilleur = Math.min(x.rangA || 9, x.rangB || 9);
  if (meilleur === 1) ajoute(1, 'premier d’un classement');
  else if (meilleur === 2) ajoute(0.5, 'deuxième d’un classement');
  if (x.coeur) ajoute(2, 'ton coup de cœur ❤');

  const h = x.hist || {};
  // Historique global du cheval : le gros du réglage.
  if (h.courses >= 3) {
    ajoute(r1(taux(h.top3, h.courses) * 16 - 5),
      h.top3 + '/' + h.courses + ' dans les 3 (historique)');
  } else if (h.courses > 0) {
    ajoute(r1(taux(h.top3, h.courses) * 6 - 2),
      h.top3 + '/' + h.courses + ' dans les 3 (historique, peu de courses connues)');
  }
  if (h.victoires) ajoute(Math.min(4, h.victoires * 1.5), h.victoires + ' victoire(s) dans l’historique');
  // Secours carrière (palmarès PMU du partant, connu même sans historique
  // détaillé) : seulement si l'historique détaillé est trop pauvre, pour ne
  // pas compter deux fois les mêmes courses.
  const car = x.carriere || {};
  if (h.courses < 3 && car.courses >= 3) {
    const top3Car = (car.victoires || 0) + (car.places || 0);
    ajoute(r1(taux(top3Car, car.courses) * 12 - 4),
      top3Car + '/' + car.courses + ' dans les 3 (carrière)');
  }
  if (!h.courses && !(car.courses >= 3)) raisons.push('historique pas encore connu');
  // Forme récente d'après la musique (5 dernières sorties lisibles).
  const forme = formeMusique(x.musique);
  if (forme.courses >= 3) {
    ajoute(r1(taux(forme.top3, forme.courses) * 8 - 3),
      'forme récente ' + forme.top3 + '/' + forme.courses + ' dans les 3');
  }

  // Driver / jockey avec ce cheval.
  if (h.monteGagne) ajoute(5, 'driver/jockey déjà gagnant avec lui');
  else if (h.monteTop3) ajoute(2.5, 'driver/jockey déjà dans les 3 avec lui');
  else if (h.monteCourses >= 3) ajoute(-3, 'driver/jockey jamais dans les 3 avec lui (' + h.monteCourses + ' courses)');

  // Ferrure / déferrage (trot surtout).
  if (x.disc === 'Trot' && x.fer) {
    if (h.ferGagne) ajoute(4, 'déjà gagnant avec cette ferrure (' + x.fer + ')');
    else if (h.ferTop3) ajoute(2, 'déjà dans les 3 avec cette ferrure (' + x.fer + ')');
    else if (h.ferCourses >= 3) ajoute(-3.5, 'jamais dans les 3 avec cette ferrure (' + x.fer + ', ' + h.ferCourses + ' courses)');
    if (x.fer === 'D4') ajoute(2.5, 'déferré des 4');
    else if (/DA|DP/.test(x.fer)) ajoute(1.5, 'déferré ' + x.fer);
  }

  // Hippodrome du jour.
  if (h.hippoVictoires) ajoute(3, 'déjà gagnant sur cet hippodrome');
  else if (h.hippoTop3) ajoute(2, 'déjà dans les 3 sur cet hippodrome');
  else if (h.hippoCourses >= 3) ajoute(-3, 'jamais dans les 3 sur cet hippodrome (' + h.hippoCourses + ' courses)');

  // Distance proche de celle du jour.
  if (h.distCourses >= 3) {
    ajoute(r1(taux(h.distTop3, h.distCourses) * 8 - 2.5),
      h.distTop3 + '/' + h.distCourses + ' dans les 3 sur distance proche');
  } else if (h.distTop3) ajoute(1.5, 'déjà dans les 3 sur distance proche');

  // Terrain du jour (galop/haies).
  if (x.disc !== 'Trot' && x.terrainCat) {
    if (h.terrainCourses >= 3) {
      ajoute(r1(taux(h.terrainTop3, h.terrainCourses) * 8 - 2.5),
        h.terrainTop3 + '/' + h.terrainCourses + ' dans les 3 sur terrain ' + x.terrainCat);
    } else if (h.terrainTop3) ajoute(1.5, 'déjà dans les 3 sur terrain ' + x.terrainCat);
  }

  // Corde au galop : tranche du jour et historique dans la même tranche.
  if (x.disc !== 'Trot' && x.corde) {
    if (x.corde <= 3) ajoute(2, 'corde ' + x.corde);
    else if (x.corde <= 6) ajoute(1, 'corde ' + x.corde);
    else if (x.corde >= 9) ajoute(-2, 'corde ' + x.corde + ' (extérieur)');
    else ajoute(-1, 'corde ' + x.corde);
    if (h.cordeCourses >= 3 && !h.cordeTop3) ajoute(-2.5, 'jamais dans les 3 dans cette tranche de corde');
    else if (h.cordeTop3) ajoute(1.5, 'déjà dans les 3 dans cette tranche de corde');
  }
  if (x.disc === 'Trot' && x.recul) ajoute(-1.5, 'rend ' + x.recul + ' m');
  return { pts: r1(pts), raisons };
}

// Sélection affinée d'une course : les chevaux cités, reclassés par la note.
// contexte = { terrain } du jour (galop/haies), pour l'historique terrain.
export function selectionAffinee(course, histParNum, contexte) {
  const synthese = nums(course.synthese);
  const j = course.sources || course.journaux || {};
  const A = nums(j.a || j.parisTurf), B = nums(j.b || j.zeturf);
  const coeur = nums(j.coeur || j.zenico);
  const enrich = new Map(((course.enrichissement && course.enrichissement.chevaux) || []).map((c) => [c.n, c]));
  const discBrute = (course.enrichissement && course.enrichissement.course && course.enrichissement.course.discipline) || course.discipline || '';
  const disc = /ATTELE|MONTE|trot/i.test(discBrute) ? 'Trot' : /HAIE|STEEPLE|CROSS|obstacle/i.test(discBrute) ? 'Obstacle' : 'Plat';
  // On classe tous les chevaux cités par le fichier (synthèse, tes
  // classements, coup de cœur, choix et notes), pas seulement les premiers
  // de la synthèse. La taille affichée/gelée est décidée par l'appelant :
  // 8 sur la course Quinté, 5 sur les autres courses du course par course.
  const C = nums(j.c || j.geny);
  const cites = [...new Set([...synthese, ...A, ...B, ...C, ...coeur,
    ...nums(course.choix), ...nums(course.notes)])];
  const classee = cites.map((n) => {
    const e = enrich.get(n) || {};
    const rangSynthese = synthese.indexOf(n) + 1 || null;
    const note = noterChevalCpc({
      rangSynthese: rangSynthese || 9,
      rangA: A.indexOf(n) + 1 || 0, rangB: B.indexOf(n) + 1 || 0,
      coeur: coeur.includes(n), disc, fer: e.fer || '', corde: e.corde || null,
      recul: e.recul || 0, terrainCat: terrainCat(contexte && contexte.terrain),
      musique: e.musique || '',
      carriere: { courses: e.courses || 0, victoires: e.victoires || 0, places: e.places || 0 },
      hist: (histParNum && histParNum[n]) || {},
    });
    return { n, nom: e.nom || '', cote: e.cote || null, fer: e.fer || '', corde: e.corde || null,
      monte: e.monte || '', entr: e.entr || '', rangSynthese,
      histCourses: ((histParNum && histParNum[n]) || {}).courses || 0,
      carriereCourses: e.courses || 0,
      coeur: coeur.includes(n), ...note };
  }).sort((a, b) => b.pts - a.pts || (a.rangSynthese || 9) - (b.rangSynthese || 9) || a.n - b.n);
  classee.forEach((x, i) => { x.rangAffine = i + 1; x.mouvement = x.rangSynthese ? x.rangSynthese - x.rangAffine : null; });
  return classee;
}
