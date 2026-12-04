// COPIE CONFORME de /repart.js (même calcul côté serveur) — modifier les deux fichiers ensemble
// Simulation « répartition simple gagnant » (04/12/2026, demande de Bruno) : à chaque course du course par course,
// 20 € répartis sur les 3 premiers de la synthèse N-TURF pour gagner la même somme quel que soit celui qui gagne,
// avec les cotes définitives du PMU et les rapports officiels. Cotes trop basses (aucun bénéfice possible) : « non jouable ».
// Même calcul côté site (pages) et côté serveur (functions/_repart.js, copie conforme) : toute modification se fait aux deux endroits.
var NTREP = (function () {
  var MISE = 20;
  var r2 = function (x) { return Math.round(x * 100) / 100; };
  // rapport simple gagnant (pour 1 €) du cheval n ; en dead-heat, le PMU donne un rapport par gagnant (avec sa combinaison)
  function rapport(raps, n, nbGagnants) {
    var G = (raps || []).filter(function (r) { return r && r.nom === 'Gagnant' && r.euros > 0; });
    for (var i = 0; i < G.length; i++) if (G[i].comb && G[i].comb.length === 1 && +G[i].comb[0] === +n) return G[i].euros;
    var sans = G.filter(function (r) { return !r.comb || !r.comb.length; });
    if (nbGagnants === 1 && sans.length === 1) return sans[0].euros;
    if (nbGagnants === 1 && G.length === 1) return G[0].euros;
    return null;
  }
  // syn : la synthèse (numéros), partants : [{n, cote, np}], gagnants : numéros arrivés 1ers (plusieurs si dead-heat), raps : rapports
  function calculer(syn, partants, gagnants, raps) {
    var choisis = (syn || []).slice(0, 3).map(Number), P = {};
    (partants || []).forEach(function (p) { P[+p.n] = p; });
    if (choisis.length < 3 || choisis.some(function (n) { return !P[n]; })) return { etat: 'sanscote' };
    var ch = choisis.filter(function (n) { return !P[n].np; });
    if (ch.length < 2) return { etat: 'nonjouable', raison: 'non-partants', chevaux: choisis.map(function (n) { return { n: n }; }) };
    if (ch.some(function (n) { return !(P[n].cote > 1); })) return { etat: 'sanscote' };
    var inv = ch.reduce(function (s, n) { return s + 1 / P[n].cote; }, 0);
    var chevaux = ch.map(function (n) { return { n: n, cote: P[n].cote }; });
    if (inv >= 1) return { etat: 'nonjouable', raison: 'cotes trop basses', chevaux: chevaux };
    var K = MISE / inv, mise = 0;
    chevaux.forEach(function (x) { x.mise = Math.round(K / x.cote * 10) / 10; mise += x.mise; }); // arrondi à 0,10 € (comme l'outil Répartition)
    mise = r2(mise);
    if (!gagnants || !gagnants.length) return { etat: 'attente', chevaux: chevaux, mise: mise };
    var retour = 0;
    for (var i = 0; i < chevaux.length; i++) {
      var x = chevaux[i];
      if (gagnants.map(Number).indexOf(x.n) < 0) continue;
      var r = rapport(raps, x.n, gagnants.length);
      if (r === null) return { etat: 'attente', chevaux: chevaux, mise: mise }; // gagnant sans rapport : jamais compté perdant
      x.gagne = r2(x.mise * r); retour += x.gagne;
    }
    retour = r2(retour);
    return { etat: 'joue', chevaux: chevaux, mise: mise, retour: retour, net: r2(retour - mise) };
  }
  return { MISE: MISE, calculer: calculer };
})();
export default NTREP;
