// Tickets : coût, gains après l'arrivée, affichage — utilisé par l'administration et l'espace membres
var NTT = (function(){
  var PARIS = {
    'Tiercé':   { k: 3, mise: 1 },
    'Quarté+':  { k: 4, mise: 1.5 },
    'Quinté+':  { k: 5, mise: 2 },
    'Multi':    { k: 4, mise: 3, ancien: true }, // anciens tickets « Multi » = Multi en 4
    // 13/12/2026 : Multi en 4, 5, 6 ou 7 — 3 € la combinaison (tarif officiel), gagnant si les 4 premiers sont dans la combinaison
    'Multi en 4': { k: 4, mise: 3 },
    'Multi en 5': { k: 5, mise: 3 },
    'Multi en 6': { k: 6, mise: 3 },
    'Multi en 7': { k: 7, mise: 3 },
    '2 sur 4':  { k: 2, mise: 3 },
    'Trio':     { k: 3, mise: 1 },
    'Super 4':  { k: 4, mise: 3, ordre: true },
    'Couplé gagnant': { k: 2, mise: 2 },
    'Couplé placé':   { k: 2, mise: 2 },
    // sur une autre course : un cheval seul, et le gagnant + placé (deux paris par combinaison, même mise sur chacun)
    'Couplé gagnant-placé': { k: 2, mise: 2, gp: ['Couplé gagnant', 'Couplé placé'] },
    'Simple gagnant': { k: 1, mise: 1 },
    'Simple placé':   { k: 1, mise: 1 },
    'Simple gagnant-placé': { k: 1, mise: 1, gp: ['Simple gagnant', 'Simple placé'] },
    // 16/12/2026 : Super Pick 5, sur la course Super Pick 5 seulement — 2 € la ligne de 5 chevaux, rapports pour 1 €,
    // payé si les 5 premiers sont dans la ligne (ordre, super désordre = sa combinaison publiée, sinon désordre) ; 4 sur 5 ne paie rien
    'Super Pick 5': { k: 5, mise: 2, pick5: true }
  };
  // les paris d'une autre course que le Quinté+ (jamais de Tiercé, Quarté+ ou Quinté+ sur une autre course)
  var PARIS_AUTRES = ['Simple gagnant', 'Simple placé', 'Simple gagnant-placé', 'Couplé gagnant', 'Couplé placé', 'Couplé gagnant-placé', 'Trio', '2 sur 4', 'Multi en 4', 'Multi en 5', 'Multi en 6', 'Multi en 7', 'Super 4'];
  function sousPari(t, nom){ var o = {}; for (var k in t) o[k] = t[k]; o.pari = nom; return o; }
  // Quatre formules au choix (MENU). « reduit » et « ligne » restent lisibles pour les anciens tickets.
  var FORMULES = { combine: 'Combiné', champ: 'Champ total', positions: 'Champ réduit', libre: 'Champ libre', reduit: 'Champ réduit', ligne: 'Ligne' };
  var MENU = ['combine', 'champ', 'positions', 'libre'];
  function esc(s){ return String(s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function eur(v){ return (Math.round(v*100)/100).toFixed(2).replace('.', ',') + ' €'; }
  function C(n, k){ if (k < 0 || n < k) return 0; var r = 1; for (var i = 1; i <= k; i++) r = r * (n - k + i) / i; return Math.round(r); }
  function F(n){ var r = 1; for (var i = 2; i <= n; i++) r *= i; return r; }
  function nums(t){ var out = []; String(t||'').split(/[^0-9]+/).forEach(function(x){ var n = parseInt(x,10); if (n > 0 && n < 31 && out.indexOf(n) < 0) out.push(n); }); return out; }

  // Paris sans ordre (2 sur 4, Trio, Multi, Couplés) saisis « par place » avec plus de cases que de chevaux du pari
  // (ex. 2 sur 4 : 7 10 1) : ce sont des chevaux joués en combiné, pas des places (7-10, 7-1, 10-1)
  var SANS_ORDRE = ['2 sur 4', 'Trio', 'Multi', 'Multi en 4', 'Multi en 5', 'Multi en 6', 'Multi en 7', 'Couplé gagnant', 'Couplé placé', 'Couplé gagnant-placé', 'Simple gagnant', 'Simple placé', 'Simple gagnant-placé'];
  function norm(t){
    var P = PARIS[t && t.pari];
    t = completer(t, P);
    if (!P || t.formule !== 'positions' || SANS_ORDRE.indexOf(t.pari) < 0) return t;
    var sp = t.spec || [], fixes = sp.filter(function(v){ return v !== 'X'; });
    if (sp.length === P.k) return t;
    var o = {}; for (var k in t) o[k] = t[k];
    if (fixes.length === sp.length) { o.formule = 'combine'; o.chevaux = fixes; o.associes = []; o.spec = undefined; o.depuisPlaces = true; return o; }
    if (fixes.length < P.k) { o.formule = 'reduit'; o.bases = fixes; o.spec = undefined; return o; }
    return t;
  }

  // Champ (total ou réduit par place) écrit avec moins de cases que de places, avec 2 ou 3 X (ex. Quinté+ 11 6 X X) :
  // les places qui manquent sont des X (11 6 X X X). Un X par place libre, autant de X qu'on veut.
  function completer(t, P){
    if (t && P && t.formule === 'libre') {
      var pl = t.places || []; if (pl.length >= P.k) return t;
      var q = {}; for (var kk in t) q[kk] = t[kk]; q.places = pl.slice(); while (q.places.length < P.k) q.places.push('X'); return q;
    }
    if (!t || !P || (t.formule !== 'champ' && t.formule !== 'positions')) return t;
    var sp = t.spec || [];
    if (sp.length >= P.k || (sp.indexOf('X') < 0 && t.formule !== 'positions')) return t;
    var o = {}; for (var k in t) o[k] = t[k];
    o.spec = sp.slice(); while (o.spec.length < P.k) o.spec.push('X');
    return o;
  }

  // ensemble des chevaux possibles d'un ticket
  function pool(t, partants){
    if (t.formule === 'champ') { var p = []; for (var i = 1; i <= (partants || 0); i++) p.push(i); return p; }
    // champ réduit : les bases + les associés choisis
    if (t.formule === 'reduit') return (t.bases || []).concat((t.associes || []).filter(function(n){ return (t.bases || []).indexOf(n) < 0; }));
    return t.chevaux || [];
  }
  // champ réduit par place : chaque place reçoit un cheval précis ou X (= la liste des associés)
  // Champ avec X placé à la main (ex. 9 X 12 13 14) : chaque place = un cheval précis, ou X = tous les autres partants
  function parPlace(t){
    if (t.formule === 'positions' || t.formule === 'libre') return true;
    var P = PARIS[t.pari];
    return t.formule === 'champ' && !!P && !!t.spec && t.spec.indexOf('X') >= 0 && t.spec.length === P.k;
  }
  // Ce qu'on garde de la saisie d'un champ : la place du X si elle est écrite (une case par place),
  // sinon (pas de X, ou X seulement à la fin) le champ classique « bases + X »
  function specChamp(spec, pari){
    var P = PARIS[pari]; spec = spec || [];
    var ix = spec.indexOf('X');
    if (!P || ix < 0) return undefined;
    var nbX = spec.filter(function(v){ return v === 'X'; }).length;
    if (spec.length < P.k && nbX === 1 && ix === spec.length - 1) return undefined;
    return spec;
  }
  // champ libre écrit « 5 6 / 15 / 13 8 / X » : une place par morceau, X = tous les partants
  function lirePlaces(txt){ return String(txt||'').split('/').map(function(x){ return /^\s*x\s*$/i.test(x) ? 'X' : nums(x); }).filter(function(p){ return p === 'X' || p.length; }); }
  // une saisie (formule + case Chevaux + case Associés) -> les champs du ticket ; le X reste toujours à la place écrite
  function depuisSaisie(f, txt, associes, pari){
    var o = { formule: f, chevaux: [], bases: [], spec: undefined, places: undefined, associes: [] };
    if (f === 'positions') { o.spec = lireSpec(txt); o.associes = associes || []; }
    else if (f === 'champ') { o.bases = nums(txt); o.spec = specChamp(lireSpec(txt), pari); }
    else if (f === 'libre') o.places = lirePlaces(txt);
    else if (f === 'reduit') { o.bases = nums(txt); o.associes = associes || []; }
    else o.chevaux = nums(txt);
    return o;
  }
  function lireSpec(txt){ return String(txt||'').split(/[\s,;.\/-]+/).filter(Boolean).map(function(x){ return /^x$/i.test(x) ? 'X' : parseInt(x,10); }).filter(function(x){ return x === 'X' || x > 0; }); }
  function tuples(t, cb, partants){
    if (t.formule === 'libre') {
      // champ libre : une liste de chevaux par place (X = tous les partants) ; chaque ligne différente = une combinaison
      var ens2 = SANS_ORDRE.indexOf(t.pari) >= 0, vus = {}, tousL = []; for (var a = 1; a <= (partants || 0); a++) tousL.push(a);
      var colsL = (t.places || []).map(function(p){ return p === 'X' ? tousL : p; }), useL = {}, accL = [];
      (function recL(i){ if (i === colsL.length) { if (ens2) { var cl = accL.slice().sort(function(x, y){ return x - y; }).join('-'); if (vus[cl]) return; vus[cl] = 1; } cb(accL.slice()); return; } colsL[i].forEach(function(n){ if (useL[n]) return; useL[n] = 1; accL.push(n); recL(i+1); accL.pop(); useL[n] = 0; }); })(0);
      return;
    }
    var tous = [];
    if (t.formule === 'champ') { var fixes = (t.spec || []).filter(function(v){ return v !== 'X'; }); for (var i = 1; i <= (partants || 0); i++) if (fixes.indexOf(i) < 0) tous.push(i); }
    var sp = t.spec || [], ens = SANS_ORDRE.indexOf(t.pari) >= 0;
    var cols = sp.map(function(v){ return v === 'X' ? (t.formule === 'champ' ? tous : (t.associes || [])) : [v]; }), used = {}, acc = [];
    // Tiercé, Quarté+, Quinté+ et Super 4 joués par place : chaque permutation des chevaux aux places X est une combinaison
    // à part, payée à part (1 2 3 X X avec 4 et 5 = 1-2-3-4-5 et 1-2-3-5-4 : 2 combinaisons, donc 2 fois la mise).
    // Paris sans ordre (Trio, Multi, 2 sur 4, Couplés) : 9-12 et 12-9 aux places X sont la même combinaison, comptée une fois.
    (function rec(i, dern){ if (i === cols.length) { cb(acc.slice()); return; } var estX = sp[i] === 'X'; cols[i].forEach(function(n, j){ if (used[n] || (ens && estX && j <= dern)) return; used[n] = 1; acc.push(n); rec(i+1, ens && estX ? j : dern); acc.pop(); used[n] = 0; }); })(0, -1);
  }
  function combinaisons(t, partants){
    var G = PARIS[t && t.pari]; if (G && G.gp) return 2 * combinaisons(sousPari(t, G.gp[0]), partants);
    t = norm(t);
    var P = PARIS[t.pari]; if (!P) return 0;
    if (t.formule === 'positions' || t.formule === 'libre' || (t.formule === 'champ' && t.spec)) { if (!parPlace(t)) return 0; var c = 0; tuples(t, function(){ c++; }, partants); return c; }
    if (t.formule === 'ligne') return (t.chevaux || []).length === P.k ? 1 : 0;
    if (t.formule === 'reduit') {
      var bb = (t.bases || []).length; if (!bb || bb >= P.k) return 0;
      var cr = C(pool(t).length - bb, P.k - bb);
      return P.ordre ? cr * F(P.k) : cr;
    }
    var b = t.formule === 'champ' ? (t.bases || []).length : 0;
    var n = t.formule === 'champ' ? (partants || 0) - b : (t.chevaux || []).length;
    var c = C(n, P.k - b);
    return P.ordre ? c * F(P.k) : c;
  }
  function cout(t, partants){ return combinaisons(t, partants) * (t.mise || 0); }

  // ---- rapports : PMU en direct d'abord, sinon ceux du fichier ----
  function cle(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]/g,''); }
  function chercher(raps, noms){
    for (var i = 0; i < noms.length; i++) for (var j = 0; j < raps.length; j++) if (cle(raps[j].nom) === noms[i]) return raps[j].euros;
    return undefined;
  }
  var CLES = {
    'Tiercé ordre': ['tierceordre'], 'Tiercé désordre': ['tiercedesordre'], 'Tiercé 1 NP': ['tierce1np'],
    'Quarté ordre': ['quarteordre'], 'Quarté désordre': ['quartedesordre'], 'Quarté bonus 3': ['quartebonus3', 'quartebonus'],
    'Quinté ordre': ['quinteordre'], 'Quinté désordre': ['quintedesordre'], 'Quinté bonus 4': ['quintebonus4', 'quintebonus4sur5'],
    'Quinté bonus 4 sur 5': ['quintebonus4sur5'], 'Quinté bonus 3': ['quintebonus3'],
    'Multi en 4': ['multien4', 'minimultien4', 'multi'], 'Multi en 5': ['multien5', 'minimultien5'], 'Multi en 6': ['multien6', 'minimultien6'], 'Multi en 7': ['multien7', 'minimultien7'], '2 sur 4': ['2sur4', 'deuxsurquatre'], 'Trio': ['trio'], 'Super 4': ['super4'],
    'Couplé gagnant': ['couplegagnant'], 'Gagnant': ['gagnant']
  };
  function rapport(nom, raps){
    // couplé placé : un rapport par paire (« Couplé placé 2-7 »), retrouvé par ses deux numéros
    var msp = String(nom).match(/^Placé (\d+)$/);
    if (msp) {
      for (var q = 0; q < raps.length; q++) {
        var mm = String(raps[q].nom || '').match(/^placé\s+(\d+)$/i);
        if (mm && +mm[1] === +msp[1]) { var ee = raps[q].euros; return typeof ee === 'string' ? (parseFloat(ee.replace(',', '.')) || 0) : ee; }
      }
      return undefined;
    }
    var mcp = String(nom).match(/^Couplé placé (\d+)-(\d+)$/);
    if (mcp) {
      for (var j = 0; j < raps.length; j++) {
        if (!/^couplé placé/i.test(String(raps[j].nom || ''))) continue;
        var nn = String(raps[j].nom).replace(/^couplé placé/i, '').split(/[^0-9]+/).filter(Boolean).map(Number);
        if (nn.length === 2 && nn.indexOf(+mcp[1]) >= 0 && nn.indexOf(+mcp[2]) >= 0) { var e = raps[j].euros; return typeof e === 'string' ? (parseFloat(e.replace(',', '.')) || 0) : e; }
      }
      return undefined;
    }
    // super désordre du Super Pick 5 : un rapport par combinaison (« Super Pick 5 super désordre 3-5-1-2-4 »)
    var msd = String(nom).match(/^Super Pick 5 super désordre ([\d-]+)$/);
    if (msd) { for (var q2 = 0; q2 < raps.length; q2++) if (cle(raps[q2].nom) === 'superpick5superdesordre' && (raps[q2].comb || []).join('-') === msd[1]) return raps[q2].euros; return undefined; }
    var v = chercher(raps, CLES[nom] || [cle(nom)]);
    if (typeof v === 'string') { v = parseFloat(v.replace(',', '.')); if (isNaN(v)) v = 0; }
    return v;
  }

  // ---- gains d'un ticket ----
  function contient(S, T){ return T.every(function(x){ return S.indexOf(x) >= 0; }); }
  function inter(S, T){ return S.filter(function(x){ return T.indexOf(x) >= 0; }).length; }
  function sousEnsembles(arr, k, fixe, cb){
    var reste = arr.filter(function(x){ return fixe.indexOf(x) < 0; }), m = k - fixe.length;
    if (m < 0) return;
    (function rec(s, acc){ if (acc.length === m) { cb(fixe.concat(acc)); return; } for (var i = s; i < reste.length; i++){ acc.push(reste[i]); rec(i+1, acc); acc.pop(); } })(0, []);
  }
  // np = numéros des non-partants. Règlement PMU (Tiercé art. 79, Quarté+ art. 101, Quinté+ art. 124) :
  //  - 2 non-partants ou plus dans une combinaison : remboursée ;
  //  - Tiercé avec 1 non-partant : rapport « Tiercé 1 NP » si les 2 autres chevaux sont aux 2 premières places, sinon perdue ;
  //  - Quarté+ avec 1 non-partant : 2 fois le rapport Bonus si les 3 autres sont les 3 premiers (dans n'importe quel ordre), sinon perdue ;
  //  - Quinté+ avec 1 non-partant : requalifiée en Quarté+ sur les 4 autres chevaux (ordre, désordre, bonus 3).
  // Dead-heat (chevaux ex aequo) : variantes = les ordres d'arrivée possibles (ex. 10-2-15-3-14 et 10-2-15-14-3, Quinté du 02/12/2026).
  // Chaque combinaison est payée une seule fois, au meilleur des ordres possibles, avec le rapport publié pour sa combinaison.
  function cleN(s){ return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,''); }
  function rapsVariante(raps, v){
    var avec = {}; (raps || []).forEach(function(r){ if (r && r.comb && r.comb.length) avec[cleN(r.nom)] = 1; });
    return (raps || []).filter(function(r){
      var cb = r && r.comb; if (!cb || !cb.length) return !avec[cleN(r && r.nom)];
      var nom = String(r.nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), top = v.slice(0, cb.length);
      if (top.length < cb.length) return false;
      var dedans = cb.every(function(n){ return top.indexOf(n) >= 0; });
      if (/desordre/.test(nom)) return dedans;
      if (/ordre|super 4/.test(nom) || nom === 'gagnant') return cb.every(function(n, i){ return top[i] === n; });
      if (/^(multi|mini multi|trio|couple gagnant)/.test(nom)) return dedans;
      return true;
    });
  }
  function gains(t, arrivee, raps, partants, np, variantes){
    var G = PARIS[t && t.pari];
    if (G && G.gp) {
      // gagnant + placé : les deux paris, chacun à la mise indiquée
      var a = gains(sousPari(t, G.gp[0]), arrivee, raps, partants, np, variantes), b = gains(sousPari(t, G.gp[1]), arrivee, raps, partants, np, variantes);
      if (!a || !b) return null;
      return { gagne: a.gagne + b.gagne, detail: a.detail.concat(b.detail), attente: a.attente || b.attente };
    }
    t = norm(t);
    var P = PARIS[t.pari]; if (!P || !arrivee || arrivee.length < Math.min(Math.max(P.k, 2), 4)) return null;
    var nPlaces = partants && partants <= 7 ? 2 : 3; // simple placé : 2 places à 7 partants ou moins
    var V = variantes && variantes.length > 1 ? variantes : [arrivee];
    var A, T3, T4, T5, NP = np || [], rapsV = raps;
    var lignes = {}, manque = false, parCombi = {}, ordreCles = [], cleC = '', cand = null;
    // une combinaison peut gagner selon plusieurs ordres d'arrivée : on garde le meilleur
    function ajoute(nom){
      if (!cand) cand = { noms: [], r: [], total: 0, manque: false };
      var r = nom === 'Remboursé (non-partants)' ? 0 : rapport(nom, rapsV);
      cand.noms.push(nom); cand.r.push(r);
      if (r === undefined) cand.manque = true; else cand.total += (+r || 0);
    }
    function garder(){
      if (!cand) return;
      var b = parCombi[cleC];
      if (!b) { parCombi[cleC] = cand; ordreCles.push(cleC); }
      else if ((b.manque && !cand.manque) || (b.manque === cand.manque && cand.total > b.total)) parCombi[cleC] = cand;
      cand = null;
    }
    function memeOrdre(R, T){ return R.length >= T.length && T.every(function(n, i){ return R[i] === n; }); }
    function evalue(S, ordreExact){
      var nNP = NP.length ? S.filter(function(n){ return NP.indexOf(n) >= 0; }).length : 0;
      // couplé avec un non-partant : la combinaison est remboursée
      if (nNP >= 1 && /^(Couplé|Simple)/.test(t.pari)) { ajoute('Remboursé (non-partants)'); return; }
      if (nNP >= 2 && (t.pari === 'Tiercé' || t.pari === 'Quarté+' || t.pari === 'Quinté+')) { ajoute('Remboursé (non-partants)'); return; }
      if (nNP === 1) {
        var R = S.filter(function(n){ return NP.indexOf(n) < 0; }), ord = ordreExact !== false && ordreExact !== null;
        if (t.pari === 'Tiercé') { if (contient(R, A.slice(0,2))) ajoute('Tiercé 1 NP'); return; }
        if (t.pari === 'Quarté+') { if (contient(R, T3)) { ajoute('Quarté bonus 3'); ajoute('Quarté bonus 3'); } return; }
        if (t.pari === 'Quinté+') {
          if (contient(R, T4)) ajoute(ord && memeOrdre(R, T4) ? 'Quarté ordre' : 'Quarté désordre');
          else if (contient(R, T3)) ajoute('Quarté bonus 3');
          return;
        }
        if (t.pari === 'Super Pick 5') { if (contient(R, T4)) ajoute('Super Pick 5 1NP'); return;
        }
      }
      switch (t.pari) {
        case 'Tiercé': if (contient(S, T3)) ajoute(ordreExact === true ? 'Tiercé ordre' : 'Tiercé désordre'); break;
        case 'Quarté+': if (contient(S, T4)) ajoute(ordreExact === true ? 'Quarté ordre' : 'Quarté désordre'); else if (contient(S, T3)) ajoute('Quarté bonus 3'); break;
        case 'Quinté+':
          if (T5.length === 5 && contient(S, T5)) ajoute(ordreExact === true ? 'Quinté ordre' : 'Quinté désordre');
          else if (contient(S, T4)) ajoute('Quinté bonus 4');
          else if (T5.length === 5 && inter(S, T5) === 4) ajoute('Quinté bonus 4 sur 5');
          else if (contient(S, T3)) ajoute('Quinté bonus 3');
          break;
        case 'Multi': if (contient(S, T4)) ajoute('Multi en 4'); break;
        case 'Multi en 4': case 'Multi en 5': case 'Multi en 6': case 'Multi en 7': if (contient(S, T4)) ajoute(t.pari); break;
        case '2 sur 4': if (contient(T4, S)) ajoute('2 sur 4'); break;
        case 'Trio': if (contient(S, T3)) ajoute('Trio'); break;
        case 'Super 4': if (ordreExact === true) ajoute('Super 4'); break;
        case 'Super Pick 5':
          if (T5.length === 5 && contient(S, T5)) {
            var sd = ordreExact !== false && (rapsV || []).some(function(r){ return cle(r.nom) === 'superpick5superdesordre' && (r.comb || []).join('-') === S.slice(0, 5).join('-'); });
            ajoute(ordreExact === true ? 'Super Pick 5 ordre' : sd ? 'Super Pick 5 super désordre ' + S.slice(0, 5).join('-') : 'Super Pick 5 désordre');
          }
          break;
        case 'Simple gagnant': if (S[0] === A[0]) ajoute('Gagnant'); break;
        case 'Simple placé': if (A.slice(0, nPlaces).indexOf(S[0]) >= 0) ajoute('Placé ' + S[0]); break;
        case 'Couplé gagnant': if (A.length >= 2 && contient(S, A.slice(0,2))) ajoute('Couplé gagnant'); break;
        case 'Couplé placé': if (T3.length === 3 && contient(T3, S)) ajoute('Couplé placé ' + S.slice().sort(function(a, b){ return a - b; }).join('-')); break;
      }
    }
    // les chevaux des X sont rangés comme à l'arrivée quand c'est possible (pour reconnaître l'ordre exact)
    function rangerX(sp, L, A){
      var xs = [], R = L.slice(); sp.forEach(function(v, i){ if (v === 'X') xs.push(L[i]); });
      var libres = xs.slice();
      sp.forEach(function(v, i){ if (v === 'X' && libres.indexOf(A[i]) >= 0) { R[i] = A[i]; libres.splice(libres.indexOf(A[i]), 1); } else if (v === 'X') R[i] = null; });
      sp.forEach(function(v, i){ if (v === 'X' && R[i] === null) R[i] = libres.shift(); });
      return R;
    }
    V.forEach(function(Av){
      A = Av; T3 = A.slice(0,3); T4 = A.slice(0,4); T5 = A.slice(0,5);
      rapsV = V.length > 1 ? rapsVariante(raps, A) : raps;
      if (parPlace(t)) {
        // chaque permutation est jouée telle quelle ; pour les paris sans ordre, les chevaux des X sont rangés comme à l'arrivée
        var sansOrdre = SANS_ORDRE.indexOf(t.pari) >= 0;
        tuples(t, function(L){ cleC = L.join('-'); if (sansOrdre && t.formule !== 'libre') L = rangerX(t.spec || [], L, A); evalue(L, L.every(function(n, i){ return A[i] === n; }) ? true : 'rang'); garder(); }, partants);
      } else if (t.formule === 'ligne') {
        var L = t.chevaux || [];
        var exact = L.slice(0, P.k).every(function(n, i){ return A[i] === n; });
        cleC = 'ligne'; evalue(L, exact ? true : 'rang'); garder();
      } else if (P.ordre) {
        // Super 4 combiné ou en champ : gagnant si les 4 premiers sont tous dans le jeu
        var pl = pool(t, partants), bs = t.formule === 'champ' || t.formule === 'reduit' ? (t.bases || []) : [];
        cleC = 'super4:' + T4.join('-');
        if (contient(pl, T4) && contient(T4, bs)) ajoute('Super 4');
        garder();
      } else {
        sousEnsembles(pool(t, partants), P.k, t.formule === 'champ' || t.formule === 'reduit' ? (t.bases || []) : [], function(S){ cleC = S.join('-'); evalue(S, t.pari === 'Super Pick 5' ? (S.every(function(n, i){ return A[i] === n; }) ? true : 'rang') : false); garder(); });
      }
    });
    // une ligne par pari et par rapport (en cas de dead-heat, un même pari peut avoir deux rapports)
    var ordreL = [];
    ordreCles.forEach(function(k){ var c = parCombi[k]; c.noms.forEach(function(nom, i){ var id = nom + '|' + c.r[i]; if (!lignes[id]) { lignes[id] = { nom: nom, r: c.r[i], n: 0 }; ordreL.push(id); } lignes[id].n++; }); });
    var total = 0, detail = [];
    ordreL.forEach(function(id){
      var x = lignes[id], nom = x.nom;
      if (nom === 'Remboursé (non-partants)') { var rb = (t.mise || 0) * x.n; total += rb; detail.push(x.n + ' × ' + nom + ' : ' + eur(rb)); return; }
      var r = x.r;
      if (r === undefined) { manque = true; detail.push(x.n + ' × ' + nom + ' (rapport en attente)'); return; }
      var g = r * (t.mise || 0) * x.n;
      total += g; detail.push(x.n + ' × ' + nom + ' : ' + eur(g));
    });
    return { gagne: total, detail: detail, attente: manque };
  }

  // ---- affichage ----
  // ce qui s'écrit sur le ticket : le X reste à la place choisie
  // un X par place libre : Quinté+ avec 3 bases = 11 6 8 X X ; avec 2 bases = 11 6 X X X
  function xLibres(t){ var P = PARIS[t.pari], n = P ? P.k - (t.bases || []).length : 1; var o = []; for (var i = 0; i < Math.max(1, n); i++) o.push('X'); return o; }
  function vue(t){
    t = completer(t, PARIS[t.pari]);
    if (t.formule === 'champ') return t.spec ? t.spec : (t.bases || []).concat(xLibres(t));
    if (t.formule === 'reduit') return (t.bases || []).concat(xLibres(t));
    if (t.formule === 'libre') return (t.places || []).map(function(p){ return p === 'X' ? 'X' : p.join('-'); });
    return t.formule === 'positions' ? (t.spec || []) : (t.chevaux || []);
  }

  // le nom des chevaux de base d'un ticket en champ réduit (« Base : 9 NOM DU CHEVAL »)
  function basesNoms(t, noms){
    noms = t.noms || noms || {};
    if (t.depuisPlaces) { var Lc = t.chevaux || []; return Lc.some(function(n){ return noms[n]; }) ? '<p class="assoc noms"><b>Chevaux :</b> '+Lc.map(function(n){ return esc(n)+(noms[n] ? ' '+(window.lienCheval ? lienCheval(noms[n]) : esc(noms[n])) : ''); }).join(' · ')+'</p>' : ''; }
    if (t.formule === 'libre') { var Ul = []; (t.places || []).forEach(function(p){ if (p !== 'X') p.forEach(function(n){ if (Ul.indexOf(n) < 0) Ul.push(n); }); });
      return Ul.some(function(n){ return noms[n]; }) ? '<p class="assoc noms"><b>Chevaux :</b> '+Ul.map(function(n){ return esc(n)+(noms[n] ? ' '+(window.lienCheval ? lienCheval(noms[n]) : esc(noms[n])) : ''); }).join(' · ')+'</p>' : ''; }
    // 06/12/2026 : en combiné (simple, couplé, trio… sur une autre course) les noms des chevaux manquaient
    var base = t.formule === 'reduit' || t.formule === 'positions' || t.formule === 'champ';
    var B = t.formule === 'reduit' || t.formule === 'champ' ? (t.bases || []) : t.formule === 'positions' ? (t.spec || []).filter(function(v){ return v !== 'X'; }) : (t.chevaux || []).filter(function(v){ return v !== 'X'; });
    if (!B.length || !B.some(function(n){ return noms[n]; })) return '';
    return '<p class="assoc noms"><b>'+(base ? (B.length > 1 ? 'Bases' : 'Base') : (B.length > 1 ? 'Chevaux' : 'Cheval'))+' :</b> '+B.map(function(n){ return esc(n)+(noms[n] ? ' '+(window.lienCheval ? lienCheval(noms[n]) : esc(noms[n])) : ''); }).join(' · ')+'</p>';
  }
  function rendu(T, ctx){
    ctx = ctx || {};
    var arr = ctx.arrivee || [], raps = ctx.rapports || [], partants = ctx.partants || 0;
    if (!T || !T.tickets || !T.tickets.length) return '<p class="empty">Les tickets du jour arrivent.</p>';
    var totM = 0, totG = 0, fini = arr.length >= 3, attente = false;
    var h = '<p class="lead">Tickets du Quinté+ du '+esc(T.date || '')+'</p>';
    T.tickets.forEach(function(t0, i){
      var t = norm(t0), P = PARIS[t.pari] || {}, nb = combinaisons(t, partants), c = nb * (t.mise || 0); totM += c;
      var g = fini ? gains(t, arr, raps, partants, ctx.np, ctx.variantes) : null, gagne = null;
      if (t.gainManuel !== undefined && t.gainManuel !== null && t.gainManuel !== '') gagne = parseFloat(t.gainManuel) || 0;
      else if (g) { gagne = g.gagne; if (g.attente) attente = true; }
      if (gagne !== null) totG += gagne;
      var ch = vue(t);
      h += '<div class="tkt'+(gagne > 0 ? ' gagnant' : '')+'"><div class="tkh"><b>'+esc(t.auteur || '')+'</b><span>'+esc(t.pari)+' · '+esc(FORMULES[t.formule] || '')+'</span></div>';
      h += '<div class="sel">'+ch.map(function(n){ var hit = arr.slice(0,5).indexOf(n) >= 0; return '<span class="ch'+((t.formule==='champ' || t.formule==='reduit') && n !== 'X' ? ' piv' : '')+(n === 'X' ? ' xx' : '')+(hit?' hit':'')+'">'+esc(n)+'</span>'; }).join('')+'</div>';
      h += basesNoms(t, ctx.noms);
      if (t.formule === 'champ' && t.spec) h += '<p class="assoc">X = tous les autres partants, à la place indiquée</p>';
      else if (t.formule === 'libre') h += '<p class="assoc">Une case par place (1er, 2e, 3e…)' + (ch.indexOf('X') >= 0 ? ' · X = tous les partants' : '') + '</p>';
      else if (t.associes && t.associes.length) h += '<p class="assoc xas">Associés : '+t.associes.map(esc).join(' - ')+'</p>';
      h += '<div class="tkb"><span>'+nb+' combinaison'+(nb>1?'s':'')+' × '+eur(t.mise || 0)+'</span><b>'+eur(c)+'</b></div>';
      if (gagne !== null) {
        h += '<div class="tkb"><span>Gagné'+(t.gainManuel!==undefined && t.gainManuel!==null && t.gainManuel!=='' ? ' (saisi)' : '')+'</span><b class="'+(gagne>0?'pos':'')+'">'+eur(gagne)+'</b></div>';
        if (g && g.detail.length && (t.gainManuel === undefined || t.gainManuel === null || t.gainManuel === '')) h += '<p class="assoc">'+g.detail.map(esc).join(' · ')+'</p>';
        // contre-contrôle : une combinaison gagnante dont le rapport manque n'est jamais comptée comme perdue
        if (g && g.attente) h += '<p class="assoc" style="color:#b06000;font-weight:700">⚠ Combinaison gagnante dont le rapport n\'est pas encore lu : le net sera juste dès qu\'il le sera.</p><div class="tkb"><span>Net</span><b style="color:#b06000">en attente</b></div>';
        else h += '<div class="tkb"><span>Net</span><b class="'+(gagne-c>=0?'pos':'neg')+'">'+(gagne-c>=0?'+':'−')+eur(Math.abs(gagne-c))+'</b></div>';
      }
      h += '</div>';
    });
    h += '<div class="bilan"><div class="tot"><b>Mise totale</b><b>'+eur(totM)+'</b></div>';
    if (fini) {
      h += '<div><span>Gagné'+(attente?' (au moins)':'')+'</span><span class="'+(totG>0?'pos':'')+'">'+eur(totG)+'</span></div>' + (attente ? '<div><span>Net</span><span style="color:#b06000;font-weight:800">en attente</span></div>' : '<div><span>Net</span><span class="'+(totG-totM>=0?'pos':'neg')+'">'+(totG-totM>=0?'+':'−')+eur(Math.abs(totG-totM))+'</span></div>');
      if (attente) h += '<p class="note2" style="color:#b06000">⚠ Au moins une combinaison gagnante attend son rapport : le net n\'est pas affiché tant qu\'il n\'est pas complet (jamais compté perdant à tort).</p>';
    } else h += '<p class="note2">Gagné et net s\'afficheront après l\'arrivée.</p>';
    h += '</div>';
    return h;
  }

  // ---- lecture d'une liste collée en texte ----
  // Une ligne par ticket, par exemple :
  //   Quinté+ | TCR | 9 12 13 14 6 1
  //   Tiercé | Choix Bruno | 9 12 | champ
  //   Multi | ALGO | 14 9 12 13 1 8 | combiné | 0,50
  function lireTexte(txt){
    var out = [], erreurs = [];
    String(txt||'').split(/\n/).forEach(function(l, i){
      l = l.trim(); if (!l) return;
      var p = l.split('|').map(function(x){ return x.trim(); });
      var pari = Object.keys(PARIS).filter(function(k){ return cle(k) === cle(p[0]) || cle(k).replace('plus','') === cle(p[0]); })[0];
      if (!pari) { erreurs.push('Ligne '+(i+1)+' : pari inconnu « '+p[0]+' »'); return; }
      var t = { id: Date.now().toString(36) + i, pari: pari, auteur: p[1] || 'Choix Bruno', formule: 'combine', chevaux: [], bases: [], mise: PARIS[pari].mise, associes: [] };
      var f = cle(p[3] || '');
      if (f.indexOf('libre') === 0) { t.formule = 'libre'; t.places = lirePlaces(p[2]); }
      else if (f.indexOf('place') === 0 || f.indexOf('reduit') === 0) { t.formule = 'positions'; t.spec = lireSpec(p[2]); }
      else if (f.indexOf('champ') === 0) { t.formule = 'champ'; t.bases = nums(p[2]); var sc = specChamp(lireSpec(p[2]), pari); if (sc) t.spec = sc; }
      else { t.chevaux = nums(p[2]); if (f.indexOf('ligne') === 0 || f.indexOf('ordre') === 0) t.formule = 'ligne'; }
      if (p[4]) { var m = parseFloat(p[4].replace(',', '.')); if (m > 0) t.mise = m; }
      out.push(t);
    });
    return { tickets: out, erreurs: erreurs };
  }

  // ---- cheval du jour, reports et texte, publiés avec les tickets (Administration > Tickets du jour) ----
  // X vient du site, déjà complété du nom des chevaux et du résultat (aux rapports définitifs du PMU)
  function hm(t){ return t ? new Date(t).toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit', timeZone:'Europe/Paris'}).replace(':', ' h ') : ''; }
  function net(g, m){ var n = g - m; return '<b class="'+(n>=0?'pos':'neg')+'">'+(n>=0?'+':'−')+eur(Math.abs(n))+'</b>'; }
  function paragraphes(t){ return String(t || '').trim().split(/\n\s*\n/).map(function(p){ return '<p>'+esc(p).replace(/\n/g, '<br>')+'</p>'; }).join(''); }
  function renduExtras(X){
    if (!X) return '';
    var h = '';
    var k = X.cheval;
    if (k && k.n) {
      var r = k.resultat;
      h += '<div class="tkt'+(r && r.rang === 1 ? ' gagnant' : '')+'" style="text-align:center"><div class="tkh"><b>❤ Cheval du jour</b><span>R'+k.r+'C'+k.c+(k.heure ? ' · '+hm(k.heure) : '')+(k.hippodrome ? ' · '+esc(k.hippodrome) : '')+'</span></div>' +
        '<div class="sel"><span class="ch piv'+(r && r.rang && r.rang <= 3 ? ' hit' : '')+'" style="font-size:20px;min-width:40px;height:40px">'+k.n+'</span> <b style="font-size:18px">'+esc(k.nom || '')+'</b></div>' +
        (k.commentaire ? '<p class="assoc" style="font-style:italic">« '+esc(k.commentaire)+' »</p>' : '');
      if (r && r.np) h += '<div class="tkb"><span>Non partant</span><b>remboursé</b></div>';
      else if (r) h += '<div class="tkb"><span>'+(r.rang === 1 ? 'Gagnant' : r.place ? 'Placé '+r.rang+'e' : (r.rang ? r.rang+'e' : 'Non placé'))+' · '+({ G: '1 € gagnant', P: '1 € placé' }[k.pari] || '1 € gagnant + 1 € placé')+'</span><b class="'+(r.gagne + r.place > 0 ? 'pos' : '')+'">'+eur(r.gagne + r.place)+'</b></div><div class="tkb"><span>Net pour '+eur(r.mise)+' misés</span>'+net(r.gagne + r.place, r.mise)+'</div>';
      else h += '<p class="note2">Mise : '+({ G: '1 € gagnant (1,00 €)', P: '1 € placé (1,00 €)' }[k.pari] || '1 € gagnant + 1 € placé (2,00 €)')+'. Le résultat s\'affichera après l\'arrivée.</p>';
      h += '</div>';
    }
    (X.reports || []).forEach(function(p){
      var r = p.resultat, P = { G: 'gagnant', P: 'placé', GP: 'gagnant + placé', PsG: 'placé sur gagnant', GsP: 'gagnant sur placé' }[p.pari] || 'gagnant', ok1 = function(rg){ return rg && (p.pari === 'G' || p.pari === 'GsP' ? rg === 1 : rg <= 3); }, ok2 = function(rg){ return rg && (p.pari === 'G' || p.pari === 'PsG' ? rg === 1 : rg <= 3); };
      h += '<div class="tkt'+(r && r.gagne > 0 ? ' gagnant' : '')+'"><div class="tkh"><b>🔁 Report '+P+'</b><span>R'+p.r+(p.hippodrome ? ' · '+esc(p.hippodrome) : '')+'</span></div>' +
        '<div class="sel"><b style="color:#1E5BB5">Course '+p.c1+'</b> <span class="ch piv'+(ok1(p.rang1) ? ' hit' : '')+'">'+p.n1+'</span> '+esc(p.nom1 || '')+
        ' <b>→</b> <b style="color:#1E5BB5">Course '+p.c2+'</b> <span class="ch piv'+(ok2(p.rang2) ? ' hit' : '')+'">'+p.n2+'</span> '+esc(p.nom2 || '')+'</div>' +
        // GP sur GP = 4 combinaisons (gagnant→gagnant, gagnant→placé, placé→gagnant, placé→placé) : 4 € pour 1 € (12/12/2026)
        (p.pari === 'GP' ? '<p class="assoc">'+eur(p.mise)+' gagnant-placé sur le '+p.n1+' : ce qu\'il rapporte (gagnant et placé) est rejoué gagnant-placé sur le '+p.n2+' — 4 combinaisons.</p>' : '<p class="assoc">'+eur(p.mise)+' sur le '+p.n1+' en simple '+(p.pari === 'GsP' ? 'gagnant' : p.pari === 'PsG' ? 'placé' : P)+' ; tout ce qu\'il rapporte est rejoué '+(p.pari === 'GsP' ? 'placé ' : p.pari === 'PsG' ? 'gagnant ' : '')+'sur le '+p.n2+'.</p>') +
        (p.commentaire ? '<p class="assoc" style="font-style:italic">« '+esc(p.commentaire)+' »</p>' : '') +
        '<div class="tkb"><span>Mise</span><b>'+eur(p.pari === 'GP' ? 4 * p.mise : p.mise)+'</b></div>';
      if (r && r.np) h += '<p class="assoc" style="color:#b06000;font-weight:700">Un cheval du report est non partant : se reporter au règlement du PMU.</p>';
      else if (r && r.attente) h += '<div class="tkb"><span>Le '+p.n1+' rapporte, reporté sur le '+p.n2+'</span><b class="pos">'+eur(r.reporte)+'</b></div><p class="note2">Résultat final après la course '+p.c2+'.</p>';
      else if (r) h += (r.reporte ? '<div class="tkb"><span>Le '+p.n1+' rapporte, reporté sur le '+p.n2+'</span><b>'+eur(r.reporte)+'</b></div>' : '<div class="tkb"><span>Le '+p.n1+' n\'est pas '+(p.pari === 'G' ? 'gagnant' : 'placé')+'</span><b>report perdu</b></div>') +
        '<div class="tkb"><span>Gagné</span><b class="'+(r.gagne > 0 ? 'pos' : '')+'">'+eur(r.gagne)+'</b></div><div class="tkb"><span>Net pour '+eur(r.mise)+' misés</span>'+net(r.gagne, r.mise)+'</div>';
      else h += '<p class="note2">Le résultat s\'affichera après les courses.</p>';
      h += '</div>';
    });
    h += renduAutres(X);
    if (X.texte && String(X.texte).trim()) h += '<div class="tkt"><div class="tkh"><b>📝 '+esc(X.titre || 'Le mot du jour')+'</b></div><div style="text-align:left;line-height:1.5">'+(/<[a-z][^>]*>/i.test(X.texte) ? String(X.texte) : paragraphes(X.texte))+'</div></div>';
    return h;
  }

  // tickets sur d'autres courses que le Quinté+ (couplé, trio, tiercé… en combiné, champ réduit ou champ total)
  function renduAutres(X){
    return ((X && X.autres) || []).map(function(t0){
      var t = norm(t0), r = t.resultat, arr = t.arrivee || [], P = PARIS[t.pari] || {};
      // un simple n'a pas de formule (« Combiné » n'y a pas de sens) ; la fiche pronostic des chevaux joués se place sous la course (11/12/2026)
      var simple = /^simple/i.test(t.pari || ''), fcN = vue(t).filter(function(n){ return n !== 'X'; }).concat(t.formule !== 'champ' ? (t.associes || []) : []).map(Number).filter(function(n, i, a){ return n > 0 && a.indexOf(n) === i; });
      var h = '<div class="tkt'+(r && r.gagne > 0 ? ' gagnant' : '')+'"><div class="tkh"><b>🎟️ '+esc(t.pari)+'</b><span>'+(simple ? '' : esc(FORMULES[t.formule] || ''))+'</span></div>' +
        '<p class="assoc crsl">R'+t.r+'C'+t.c+(t.heure ? ' · '+hm(t.heure) : '')+(t.hippodrome ? ' · '+esc(t.hippodrome) : '')+(t.libelle ? ' — '+esc(t.libelle) : '')+'</p>' +
        // un seul cheval joué : son commentaire devient le texte de sa fiche pronostic (12/12/2026)
        (t.r && t.c ? '<div class="fc-zone" data-k="'+t.r+'-'+t.c+'" data-n="'+fcN.join(',')+'"'+(fcN.length === 1 && t.commentaire ? ' data-com="'+esc(t.commentaire)+'"' : '')+'></div>' : '') +
        '<div class="sel">'+vue(t).map(function(n){ return '<span class="ch'+((t.formule==='champ' || t.formule==='reduit') && n !== 'X' ? ' piv' : '')+(n === 'X' ? ' xx' : '')+(arr.slice(0, Math.max(3, P.k || 3)).indexOf(n) >= 0 ? ' hit' : '')+'">'+esc(n)+'</span>'; }).join('')+'</div>';
      h += basesNoms(t);
      if (t.formule === 'champ') h += '<p class="assoc">X = tous les autres partants</p>';
      else if ((t.formule === 'reduit' || t.formule === 'positions') && t.associes && t.associes.length) h += '<p class="assoc xas">Associés : '+t.associes.map(esc).join(' - ')+'</p>';
      else if (t.formule === 'libre') h += '<p class="assoc">Une case par place (1er, 2e, 3e…)</p>';
      if (t.commentaire && !(fcN.length === 1 && t.r && t.c)) h += '<p class="assoc" style="font-style:italic">« '+esc(t.commentaire)+' »</p>';
      if (t.nb) h += '<div class="tkb"><span>'+t.nb+' combinaison'+(t.nb > 1 ? 's' : '')+' × '+eur(t.mise || 0)+'</span><b>'+eur(t.cout || 0)+'</b></div>';
      if (arr.length) h += '<p class="assoc">Arrivée : <b>'+arr.slice(0, 4).join(' - ')+'</b></p>';
      if (r && r.attente) h += '<p class="assoc" style="color:#b06000;font-weight:700">⚠ Combinaison gagnante dont le rapport n\'est pas encore lu : le net s\'affichera dès qu\'il le sera.</p>';
      else if (r) h += '<div class="tkb"><span>Gagné</span><b class="'+(r.gagne > 0 ? 'pos' : '')+'">'+eur(r.gagne)+'</b></div>'+(r.detail && r.detail.length ? '<p class="assoc">'+r.detail.map(esc).join(' · ')+'</p>' : '')+'<div class="tkb"><span>Net pour '+eur(r.mise)+' misés</span>'+net(r.gagne, r.mise)+'</div>';
      else h += '<p class="note2">Le résultat s\'affichera après l\'arrivée.</p>';
      return h + '</div>';
    }).join('');
  }

  return { basesNoms: basesNoms, renduAutres: renduAutres, renduExtras: renduExtras, paragraphes: paragraphes, PARIS: PARIS, PARIS_AUTRES: PARIS_AUTRES, FORMULES: FORMULES, MENU: MENU, depuisSaisie: depuisSaisie, lirePlaces: lirePlaces, norm: norm, parPlace: parPlace, specChamp: specChamp, lireSpec: lireSpec, vue: vue, combinaisons: combinaisons, cout: cout, gains: gains, rendu: rendu, lireTexte: lireTexte, nums: nums, eur: eur, esc: esc };
})();
