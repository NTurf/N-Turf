// Course par course historique privé (27/12/2026) : sélection affinée de test.
// Croise la synthèse déjà publiée (tes deux classements, règle gelée) avec
// l'historique aspiré depuis 2014 (ferrure/déferrage, corde au galop, driver
// déjà gagnant avec le cheval, résultats du cheval, hippodrome).
// Privé administrateur seul : rien ici ne change la synthèse publique,
// aucun nom de source, aucune promesse — un test, mesuré course par course.
const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => n > 0);

// Note un cheval cité. hist = ce que l'historique détaillé connaît de lui
// (peut être vide tant que le rattrapage depuis 2014 n'est pas fini).
export function noterChevalCpc(x) {
  let pts = 0; const raisons = [];
  const r = x.rangSynthese || 9;
  pts += Math.max(6, 30 - (r - 1) * 3);
  raisons.push('synthèse n°' + r);
  if (x.rangA && x.rangB) { pts += 6; raisons.push('cité par tes deux classements'); }
  const meilleur = Math.min(x.rangA || 9, x.rangB || 9);
  if (meilleur === 1) { pts += 4; raisons.push('premier d’un classement'); }
  else if (meilleur === 2) { pts += 2; raisons.push('deuxième d’un classement'); }
  if (x.coeur) { pts += 3; raisons.push('ton coup de cœur ❤'); }
  if (x.disc === 'Trot' && x.fer) {
    if (x.fer === 'D4') { pts += 4; raisons.push('déferré des 4'); }
    else if (x.fer === 'DA' || x.fer === 'DP') { pts += 2; raisons.push('déferré ' + x.fer); }
  }
  if (x.disc !== 'Trot' && x.corde) {
    if (x.corde <= 3) { pts += 3; raisons.push('corde ' + x.corde); }
    else if (x.corde <= 6) { pts += 1.5; raisons.push('corde ' + x.corde); }
  }
  const h = x.hist || {};
  if (h.victoires) { pts += Math.min(6, h.victoires * 2); raisons.push(h.victoires + ' victoire(s) dans l’historique'); }
  if (h.courses >= 3 && h.top3) {
    pts += Math.round((h.top3 / h.courses) * 60) / 10;
    raisons.push(h.top3 + '/' + h.courses + ' dans les 3 (historique)');
  }
  if (h.monteGagne) { pts += 5; raisons.push('driver/jockey déjà gagnant avec lui'); }
  if (h.ferGagne) { pts += 3; raisons.push('déjà gagnant avec cette ferrure'); }
  if (h.hippoTop3) { pts += 2; raisons.push('déjà dans les 3 sur cet hippodrome'); }
  return { pts: Math.round(pts * 10) / 10, raisons };
}

// Sélection affinée d'une course : les chevaux cités, reclassés par la note.
export function selectionAffinee(course, histParNum) {
  const synthese = nums(course.synthese);
  const j = course.sources || course.journaux || {};
  const A = nums(j.a || j.parisTurf), B = nums(j.b || j.zeturf);
  const coeur = nums(j.coeur || j.zenico);
  const enrich = new Map(((course.enrichissement && course.enrichissement.chevaux) || []).map((c) => [c.n, c]));
  const discBrute = (course.enrichissement && course.enrichissement.course && course.enrichissement.course.discipline) || course.discipline || '';
  const disc = /ATTELE|MONTE|trot/i.test(discBrute) ? 'Trot' : /HAIE|STEEPLE|CROSS|obstacle/i.test(discBrute) ? 'Obstacle' : 'Plat';
  const cites = [...new Set([...synthese, ...coeur])];
  return cites.map((n) => {
    const e = enrich.get(n) || {};
    const note = noterChevalCpc({
      rangSynthese: synthese.indexOf(n) + 1 || 9,
      rangA: A.indexOf(n) + 1 || 0, rangB: B.indexOf(n) + 1 || 0,
      coeur: coeur.includes(n), disc, fer: e.fer || '', corde: e.corde || null,
      hist: (histParNum && histParNum[n]) || {},
    });
    return { n, nom: e.nom || '', cote: e.cote || null, fer: e.fer || '', corde: e.corde || null,
      monte: e.monte || '', entr: e.entr || '', rangSynthese: synthese.indexOf(n) + 1 || null,
      coeur: coeur.includes(n), ...note };
  }).sort((a, b) => b.pts - a.pts || (a.rangSynthese || 9) - (b.rangSynthese || 9) || a.n - b.n);
}
