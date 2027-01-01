// Lien vers la fiche d'un pro dans Coulisses des Courses (05/12/2026) : même identifiant que l'annuaire (functions/_annuaire.js, slug)
function lienPro(type, nom){
  var id = type.slice(0, 3) + '-' + String(nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  var e = String(nom || '').replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; });
  return nom ? '<a class="lpro" style="color:inherit;text-decoration:underline dotted" href="/pro.html?id=' + encodeURIComponent(id) + '">' + e + '</a>' : '';
}
// 29/12/2026 (Bruno) : petit numéro doré en bas à droite de chaque case.
// Dans le tableau A-D, il dit la place concernée, de 1 à 5. Dans les
// classements et les approches, il dit le rang de force de la case dans
// sa ligne, calculé depuis les scores réels de cette ligne : 1 pour la
// case la plus forte, puis 2, 3 et ainsi de suite, sans jamais écrire
// simplement 1, 2, 3 à la suite quand les scores disent autre chose.
// La case doit être en position:relative pour que le petit numéro se
// pose dans son coin bas droit.
function petitPlaceQ(n){
  return '<span class="pq-place" style="position:absolute;right:3px;bottom:2px;color:#8A6400;font-size:10px;font-weight:900;line-height:1">' + n + '</span>';
}
// Lecture du fichier N-Turf (.xlsm) et affichage du Quinté — utilisé par l'administration et l'espace membres
var NT = (function(){
  function val(ws, a){ var c = ws && ws[a]; return c ? c.v : null; }
  function num(ws, a){
    var v = val(ws, a);
    if (typeof v === 'number') return Math.round(v);
    if (typeof v === 'string' && /^\s*\d{1,2}\s*$/.test(v)) return parseInt(v, 10);
    return null;
  }
  var COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function rangee(ws, ligne, de, a){
    var out = [];
    for (var i = COLS.indexOf(de); i <= COLS.indexOf(a); i++){ var n = num(ws, COLS[i] + ligne); if (n !== null) out.push(n); }
    return out;
  }
  function rapport(ws, a){
    var v = val(ws, a);
    if (v === null || v === '') return null;
    if (typeof v === 'number') return v;
    return String(v).trim();
  }
  function dateFr(v){
    if (v instanceof Date) { v = new Date(v.getTime() + 12*3600*1000); return ('0'+v.getDate()).slice(-2)+'/'+('0'+(v.getMonth()+1)).slice(-2)+'/'+v.getFullYear(); }
    return v ? String(v) : '';
  }
  // 29/12/2026 au soir (Bruno) : on n'est pas midi la veille. La cote midi
  // n'existe qu'à partir de midi, heure de Paris, le jour de la course.
  function coteMidiDisponible(date){
    var m = String(date || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    var iso = m ? m[3] + '-' + m[2] + '-' + m[1] : (/^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : '');
    if (!iso) return false;
    var morceaux = {};
    new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).forEach(function(p){ morceaux[p.type] = p.value; });
    var jourParis = morceaux.year + '-' + morceaux.month + '-' + morceaux.day;
    return iso < jourParis || (iso === jourParis && Number(morceaux.hour) >= 12);
  }
  // 30/12/2026 (Bruno) : le choix d'ouvrir ou de fermer « Citations et
  // croisements » (et le bloc voisin des cases en couleur) est gardé sur
  // l'appareil. Le bloc est régénéré à chaque rafraîchissement de la page,
  // donc sans cette mémoire il se rouvrait tout seul après fermeture.
  // Sans choix enregistré, chaque bloc garde son état habituel.
  function attributDetails(id, ouvertParDefaut){
    var ouvert = ouvertParDefaut;
    try {
      var choix = localStorage.getItem('nt_details_' + id);
      if (choix === 'ouvert') ouvert = true;
      else if (choix === 'ferme') ouvert = false;
    } catch (e) {}
    return ouvert ? ' open' : '';
  }
  if (typeof document !== 'undefined' && document.addEventListener && !window.__ntDetailsChoix) {
    window.__ntDetailsChoix = 1;
    document.addEventListener('toggle', function(e){
      var d = e.target;
      if (d && d.tagName === 'DETAILS' && (d.id === 'pq-citations' || d.id === 'pq-couleurs')) {
        try { localStorage.setItem('nt_details_' + d.id, d.open ? 'ouvert' : 'ferme'); } catch (x) {}
      }
    }, true);
  }
  function lireApproche(wb, feuille){
    var ws = wb.Sheets[feuille]; if (!ws) return null;
    return { selection: rangee(ws, 22, 'B', 'M') };
  }
  function lire(wb){
    var s = wb.Sheets['Saisie'];
    if (!s) throw new Error("La feuille « Saisie » est introuvable : est-ce bien ton fichier N-Turf ?");
    var d = {
      date: dateFr(val(s, 'B1')),
      discipline: val(s, 'E1') || '',
      partants: num(s, 'E2'),
      lignes: { A: rangee(s,4,'B','I'), B: rangee(s,5,'B','I'), C: rangee(s,6,'B','I'), D: rangee(s,7,'B','I') },
      pondere: rangee(s, 9, 'B', 'I'),
      synthese: rangee(s, 10, 'B', 'I'),
      perso: rangee(s, 11, 'B', 'I'),
      arrivee: rangee(s, 3, 'N', 'R'),
      rapports: {
        'Simple gagnant': rapport(s,'N7'), 'Simple placé 1er': rapport(s,'O7'), 'Simple placé 2e': rapport(s,'P7'), 'Simple placé 3e': rapport(s,'Q7'),
        'Couplé gagnant': rapport(s,'N9'), 'Couplé placé 1-2': rapport(s,'O9'), 'Couplé placé 1-3': rapport(s,'P9'), 'Couplé placé 2-3': rapport(s,'Q9'),
        'Tiercé ordre': rapport(s,'O10'), 'Tiercé désordre': rapport(s,'Q10'),
        'Quarté ordre': rapport(s,'O11'), 'Quarté désordre': rapport(s,'Q11'), 'Quarté bonus 3': rapport(s,'S11'),
        'Quinté ordre': rapport(s,'O12'), 'Quinté désordre': rapport(s,'Q12'), 'Quinté bonus 4': rapport(s,'S12'), 'Quinté bonus 3': rapport(s,'U12'),
        '2 sur 4': rapport(s,'O13'), 'Multi': rapport(s,'Q13')
      },
      approches: {}
    };
    Object.keys(d.rapports).forEach(function(k){ if (d.rapports[k] === null) delete d.rapports[k]; });
    // Page Score : pour chaque place, combien de fois chaque case des lignes A-D a donné cette place.
    // 29/12/2026 (Bruno) : la même page Score porte aussi la Synthèse (1-8),
    // TCR (1-12), ALGO (1-16) et les Pronos Perso (1-8), pour le dégradé de couleur.
    var sc = wb.Sheets['Score'];
    if (sc) {
      var colNom = function(n){ var s = ''; while (n > 0){ var r = (n - 1) % 26; s = COLS[r] + s; n = Math.floor((n - 1) / 26); } return s; };
      var serieScore = function(ligne, premiereColonne, nombre){
        var a = [];
        for (var k = 0; k < nombre; k++){ var v = val(sc, colNom(premiereColonne + k) + ligne); a.push(typeof v === 'number' ? v : 0); }
        return a;
      };
      d.score = [];
      for (var p = 0; p < 5; p++){
        var pl = {}, base = 2 + 5*p;
        ['A','B','C','D'].forEach(function(L, li){ pl[L] = serieScore(base + li, 2, 8); });
        pl.PONDERE = serieScore(base, 12, 8);     // L à S, « Classement Pondere »
        pl.SYNTHESE = serieScore(base + 1, 12, 8); // L à S
        pl.PERSO = serieScore(base + 2, 12, 8);   // L à S
        pl.TCR = serieScore(base, 22, 12);        // V à AG
        pl.ALGO = serieScore(base, 36, 16);       // AJ à AY
        d.score.push(pl);
      }
      // nombre de courses comptées dans la page Score = lignes de l'Archive avec une arrivée (colonne BH)
      try { var ar = wb.Sheets['Archive']; if (ar && typeof XLSX !== 'undefined') { var TA = XLSX.utils.sheet_to_json(ar, { header: 1, raw: true, defval: null }), nc = 0; for (var ia = 1; ia < TA.length; ia++){ var va = (TA[ia] || [])[59]; if (va !== null && va !== '') nc++; } if (nc) d.scoreCourses = nc; } } catch (e) {}
    }
    function txts(ligne, de, a){ var out = []; for (var i = COLS.indexOf(de); i <= COLS.indexOf(a); i++){ var v = val(s, COLS[i]+ligne); if (v !== null && v !== '') out.push(String(v).trim()); } return out; }
    d.citations = {
      une: rangee(s, 13, 'B', 'Z'),
      doublons: rangee(s, 15, 'B', 'Z'),
      plus: txts(16, 'B', 'Z').map(function(t){ var m = t.match(/^(\d+)\s*\((\d+)x\)/); return m ? { n: parseInt(m[1],10), fois: parseInt(m[2],10) } : null; }).filter(Boolean).sort(function(a,b){ return b.fois - a.fois; })
    };
    d.communs = {
      ab: rangee(s, 17, 'B', 'L'), abR4: rangee(s, 17, 'N', 'Z'),
      cd: rangee(s, 18, 'B', 'L'), cdR4: rangee(s, 18, 'N', 'Z'),
      tierce: rangee(s, 21, 'B', 'Z')
    };
    d.cotes = [];
    for (var i = 1; i < 26; i++){ var nn = num(s, COLS[i]+'23'), cv = val(s, COLS[i]+'24'); if (nn !== null && typeof cv === 'number') d.cotes.push({ n: nn, cote: cv }); }
    // 29/12/2026 (Bruno) : classement cote midi. Feuille Saisie, ligne 25 :
    // les cotes du midi sous chaque cheval, et le classement en case Z25.
    // Page TICKET MIDI, ligne 22 : la sélection du jour quand elle est là.
    d.cotesMidi = [];
    d.classementCoteMidi = [];
    d.ticketMidi = [];
    if (coteMidiDisponible(d.date)) {
      for (var im = 1; im < 26; im++){ var nm2 = num(s, COLS[im]+'23'), cm = val(s, COLS[im]+'25'); if (nm2 !== null && typeof cm === 'number') d.cotesMidi.push({ n: nm2, cote: cm }); }
      var classementMidi = String(val(s, 'Z25') || '').split(/[^0-9]+/).filter(Boolean).map(function(x){ return parseInt(x, 10); });
      if (!classementMidi.length && d.cotesMidi.length) classementMidi = d.cotesMidi.slice().sort(function(a,b){ return a.cote - b.cote; }).map(function(c){ return c.n; });
      if (classementMidi.length) d.classementCoteMidi = classementMidi;
      var ticketMidi = lireApproche(wb, 'Page TICKET MIDI');
      if (ticketMidi && ticketMidi.selection.length) d.ticketMidi = ticketMidi.selection;
    }
    [['TCR','Page TCR'],['ALGO','Page ALGO'],['PERSO','Page PERSO']].forEach(function(x){
      var a = lireApproche(wb, x[1]); if (a && a.selection.length) d.approches[x[0]] = a;
    });
    if (!d.date) throw new Error('La date (case B1 de la feuille Saisie) est vide.');
    if (d.synthese.length < 3) throw new Error('La synthèse (ligne 10 de la feuille Saisie) est vide ou incomplète.');
    return d;
  }

  function esc(s){ return String(s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function chip(n, arr, cls){
    var hit = arr.indexOf(n) >= 0;
    return '<span class="ch'+(cls?' '+cls:'')+(hit?' hit':'')+'">'+esc(n)+'</span>';
  }
  function euros(v){ return typeof v === 'number' ? v.toFixed(2).replace('.', ',') + ' €' : esc(v); }
  // 29/12/2026 (Bruno) : une seule et même couleur pour tout, en dégradé,
  // pour TCR, ALGO, PERSO et la synthèse.
  // Plus la couleur est foncée, plus cette place du classement est forte :
  // avec la page Score du fichier, les places de 1 à 5 comptent de 5 à 1.
  // Aucune promesse de gain.
  // Dernier Score vérifié dans le fichier de Bruno le 25/12/2026, en secours
  // seulement : dès qu'un dépôt du fichier apporte un Score plus frais, il remplace celui-ci.
  var SCORE_APPROCHES_DEFAUT = {
    PONDERE: [[70,43,37,26,19,15,11,15],[40,42,33,14,27,22,17,13],[26,32,22,32,25,20,12,15],[21,22,25,18,26,23,16,16],[10,23,14,9,28,22,17,30]],
    SYNTHESE: [[74,37,23,22,26,17,18,8],[41,25,28,28,16,19,18,22],[31,28,21,18,20,26,23,12],[16,29,19,28,26,17,21,13],[13,18,20,15,20,16,22,16]],
    PERSO: [[60,32,33,23,19,16,13,14],[29,36,22,18,20,26,18,17],[27,25,28,25,18,20,18,17],[24,19,24,20,27,18,22,14],[14,15,24,24,19,14,13,23]],
    TCR: [[92,50,31,32,28,31,22,17,12,8,9,3],[54,34,34,36,19,31,27,21,22,12,17,5],[43,38,25,28,33,22,38,22,19,16,16,10],[24,34,24,39,36,28,23,24,21,19,13,14],[16,24,31,20,31,26,27,26,31,16,18,6]],
    ALGO: [[30,21,15,16,9,16,12,9,7,3,2,0,1,0,0,0],[22,15,16,12,15,9,12,13,8,4,4,5,1,0,0,0],[16,15,10,15,14,15,12,8,6,7,2,4,2,0,0,0],[19,10,15,15,16,6,10,12,11,5,3,4,1,1,0,0],[7,10,10,15,7,13,11,10,11,6,5,2,2,0,0,0]]
  };
  function forcesApproche(q, nom, total){
    var poids = [5, 4, 3, 2, 1], forces = [];
    var scoreApproche = (q && q.score && q.score.length >= 5 && q.score[0] && q.score[0][nom])
      ? q.score.map(function(pl){ return pl[nom] || []; })
      : SCORE_APPROCHES_DEFAUT[nom];
    if (scoreApproche) {
      var longueurScore = (scoreApproche[0] || []).length;
      for (var i = 0; i < total; i++) {
        var f = 0, idx = Math.min(i, Math.max(0, longueurScore - 1));
        for (var p = 0; p < 5; p++) f += poids[p] * ((scoreApproche[p] || [])[idx] || 0);
        if (i >= longueurScore && longueurScore > 0) f *= Math.pow(0.92, i - longueurScore + 1);
        forces.push(f);
      }
      var max = Math.max.apply(null, forces.concat([1]));
      var min = Math.min.apply(null, forces);
      // 29/12/2026 (Bruno) : « le dégradé est toujours totalement invisible ».
      // Les forces brutes se ressemblent trop (rapport au maximum seulement) :
      // on étale chaque ligne sur toute l'échelle, de sa place la plus faible
      // affichée à sa place la plus forte, pour que l'œil voie vraiment
      // la différence, sans revenir à l'orange qui faisait mal aux yeux.
      if (max > min) return forces.map(function(f){ return (f - min) / (max - min); });
      if (max > 1) return forces.map(function(f){ return f / max; });
    }
    return Array.apply(null, { length: total }).map(function(_, i){ return total > 1 ? 1 - i / (total - 1) : 1; });
  }
  function forceApproche(q, nom, rang, total){
    return forcesApproche(q, nom, total)[rang];
  }
  // 29/12/2026 (Bruno) : le petit chiffre doré ne doit pas être écrit
  // 1, 2, 3, 4, 5 à la suite sans respecter les scores de chaque ligne.
  // Il est donc le rang de force de la case dans sa propre ligne, depuis
  // les mêmes scores réels que le dégradé : la case la plus forte porte
  // 1, la suivante 2, et une case plus loin mais plus forte qu'une case
  // précédente porte un plus petit chiffre qu'elle. Égalité de score,
  // même petit chiffre.
  function rangsDepuisForces(forces){
    return forces.map(function(f){
      return 1 + forces.filter(function(x){ return x > f + 0.000000001; }).length;
    });
  }
  function rangsApproche(q, nom, total){
    return rangsDepuisForces(forcesApproche(q, nom, total));
  }
  // La cote midi n'a pas de ligne dans la page Score : sa force vient de
  // la cote elle-même, la plus basse étant la plus forte. Le dégradé et
  // le petit chiffre suivent donc les cotes réelles du midi, pas
  // simplement l'ordre d'écriture de la ligne.
  function forcesCoteMidi(q, ligne){
    var cotes = {};
    ((q && q.cotes) || []).forEach(function(c){ cotes[c.n] = c.cote; });
    ((q && q.cotesMidi) || []).forEach(function(c){ cotes[c.n] = c.cote; });
    var valeurs = ligne.map(function(n){ return Number(cotes[n]); });
    if (!ligne.length || valeurs.some(function(v){ return !isFinite(v) || v <= 0; })) {
      return ligne.map(function(_, i){ return ligne.length > 1 ? 1 - i / (ligne.length - 1) : 1; });
    }
    var logs = valeurs.map(function(v){ return Math.log(v); });
    var min = Math.min.apply(null, logs), max = Math.max.apply(null, logs);
    if (!(max > min)) return ligne.map(function(){ return 0.5; });
    return logs.map(function(v){ return (max - v) / (max - min); });
  }
  function rangsCoteMidi(q, ligne){
    return rangsDepuisForces(forcesCoteMidi(q, ligne));
  }
  // 29/12/2026 (Bruno) : « la couleur du premier ça va, le deuxième on
  // sait pas qui c'est, le troisième on sait pas qui c'est, le quatrième
  // plus ou moins bon, le cinquième il est blanc ». Les forces brutes se
  // ressemblent trop pour porter seules le dégradé : les cases du milieu
  // se confondaient et la dernière tombait d'un coup au blanc. Échelle
  // lisible, par place : chaque case est un cran bien visible plus clair
  // que la précédente, de gauche à droite, donc on sait qui est le 2e,
  // le 3e, le 4e et le 5e. La force de la page Score ajuste seulement
  // un peu chaque cran (plus soutenu si la place est forte, plus clair
  // si elle est faible), sans jamais inverser l'ordre des crans.
  // 29/12/2026 (Bruno) : panneau validé « bleu marine doux », le moins
  // pire des panneaux proposés, et chiffres toujours en bleu marine,
  // jamais blanc puis noir : le fond reste donc clair à toutes les places.
  // 29/12/2026 (Bruno) : le dégradé par place seul ne respectait pas
  // les scores de chaque case. La couleur vient donc maintenant de la
  // force réelle de la case (forceApproche, page Score du fichier,
  // places de 1 à 5 comptées de 5 à 1) : case la plus forte de la ligne
  // en bleu marine doux soutenu (62 % de clarté), case la plus faible
  // presque blanche (90 %), et entre les deux l'écart suit l'écart des
  // scores, sans inverser leur ordre. Chiffre toujours bleu marine.
  // La cote midi, sans ligne dans la page Score, suit la force des
  // cotes réelles du midi : cote la plus basse, case la plus soutenue.
  function fondApprocheUni(q, nom, rang, total){
    var force = forceApproche(q, nom, rang, total);
    return 'hsl(214,48%,' + Math.round(90 - 28 * force) + '%)';
  }
  // 29/12/2026 (Bruno, maquette fidèle validée) : brillance douce et
  // classieuse, léger reflet en haut de chaque case, même bleu marine doux.
  function fondDepuisForce(force){
    var clair = Math.round(90 - 28 * force);
    return 'linear-gradient(180deg,hsl(214,48%,' + Math.min(96, clair + 5) + '%),hsl(214,48%,' + clair + '%))';
  }
  function fondApproche(q, nom, rang, total){
    return fondDepuisForce(forceApproche(q, nom, rang, total));
  }
  function styleApproche(q, nom, rang, total){
    return 'background:' + fondApproche(q, nom, rang, total) + '!important;color:#174A8B!important';
  }
  function styleCoteMidi(q, ligne, rang){
    return 'background:' + fondDepuisForce(forcesCoteMidi(q, ligne)[rang]) + '!important;color:#174A8B!important';
  }

  // 29/12/2026 (Bruno, maquette fidèle validée) : le premier tableau n'est
  // plus de toutes les couleurs. Une seule cohérence bleu marine doux et
  // doré fin : les meilleures cases sont soutenues, et un petit chiffre
  // doré indique la place concernée, de 1 à 5.
  // Pour chaque place, les 3 cases des lignes A-D qui l'ont donnée le plus souvent (une case = une seule place)
  function meilleuresCases(q){
    var pris = {}, couleurs = {}, parPlace = [];
    if (!q.score) return { couleurs: couleurs, parPlace: parPlace };
    for (var p = 0; p < 5; p++){
      var cases = [];
      ['A','B','C','D'].forEach(function(L){ (q.lignes[L] || []).forEach(function(n, k){ cases.push({ L: L, k: k, n: n, v: q.score[p][L][k] || 0 }); }); });
      cases.sort(function(a, b){ return b.v - a.v; });
      var libres = cases.filter(function(c){ return !pris[c.L + c.k]; }), top = libres.slice(0, 3);
      top.forEach(function(c){ pris[c.L + c.k] = 1; couleurs[c.L + c.k] = p + 1; });
      var seuil = top.length ? top[top.length-1].v : 0, chev = [];
      libres.forEach(function(c){ if ((c.v >= seuil || chev.length < 3) && chev.indexOf(c.n) < 0) chev.push(c.n); });
      parPlace.push(chev);
    }
    return { couleurs: couleurs, parPlace: parPlace };
  }
  // Ce qu'ont touché le Classement pondéré, la Synthèse et les Pronos Perso (même calcul que functions/_touches_quinte.js) :
  // les k premiers de l'arrivée tous dans le classement ; ordre si le classement les cite dans l'ordre d'arrivée.
  function cleR(x){ return String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  // Dead-heat (variantes = ordres d'arrivée possibles) : on garde le meilleur, au rapport publié pour sa combinaison
  function rapsVar(raps, v){
    var avec = {}; (raps || []).forEach(function(r){ if (r && r.comb && r.comb.length) avec[cleR(r.nom)] = 1; });
    return (raps || []).filter(function(r){
      var cb = r && r.comb; if (!cb || !cb.length) return !avec[cleR(r && r.nom)];
      var top = v.slice(0, cb.length), des = /desordre/.test(cleR(r.nom));
      return top.length === cb.length && (des ? cb.every(function(n){ return top.indexOf(n) >= 0; }) : cb.every(function(n, i){ return top[i] === n; }));
    });
  }
  // les k premiers, plus les chevaux à égalité avec le k-ième (dead-heat)
  function jusqua(arr, ex, k){
    (ex || []).forEach(function(x){ var fin = x.rang + x.chevaux.length - 1; if (x.rang <= k && fin > k) k = fin; });
    return (arr || []).slice(0, k);
  }
  // dead-heat : deux rapports du même nom → on écrit la combinaison (« Quarté+ ordre 10-2-15-3 »)
  function nomRap(T, r){ return r.comb && r.comb.length && T.filter(function(y){ return y.nom === r.nom; }).length > 1 ? r.nom + ' ' + r.comb.join('-') : r.nom; }
  function noteEx(ex){
    return (ex || []).map(function(x){ return '<p class="note2">⚖️ Dead-heat : '+x.chevaux.map(function(n){ return 'le '+n; }).join(' et ')+' à égalité pour la '+(x.rang === 1 ? '1re' : x.rang+'e')+' place.</p>'; }).join('');
  }
  function touchesClassements(q, arr, raps, variantes){
    var out = [], V = (variantes && variantes.length > 1 ? variantes : [arr || []]).map(function(v){ return v.map(Number); });
    [['pondere','Classement pondéré'],['synthese','Synthèse'],['perso','Pronos Perso']].forEach(function(c){
      var L = (q[c[0]] || []).map(Number), T = [];
      [[5,'Quinté+','Quinté'],[4,'Quarté+','Quarté'],[3,'Tiercé','Tiercé']].forEach(function(j){
        var k = j[0], best = null; if (L.length < k) return;
        V.forEach(function(A){
          if (A.length < k) return;
          var top = A.slice(0, k); if (!top.every(function(n){ return L.indexOf(n) >= 0; })) return;
          var pos = top.map(function(n){ return L.indexOf(n); }), ordre = pos.every(function(v, i){ return !i || v > pos[i-1]; });
          var cl = cleR(j[2] + (ordre ? 'ordre' : 'desordre')), r = (V.length > 1 ? rapsVar(raps, A) : (raps || [])).filter(function(x){ return cleR(x.nom) === cl && Number(x.euros) > 0; })[0];
          var x = { jeu: j[1], ordre: ordre, euros: r ? Number(r.euros) : null };
          if (!best || (x.ordre && !best.ordre) || (x.ordre === best.ordre && (x.euros || 0) > (best.euros || 0))) best = x;
        });
        if (best) T.push(best);
      });
      if (T.length) out.push({ titre: c[1], touches: T });
    });
    return out;
  }
  // 29/12/2026 (Bruno) : croisements et citations en vraies colonnes.
  // Chaque chiffre a sa propre case, toutes les cases ont la même largeur,
  // donc le premier chiffre de chaque ligne est exactement sous celui du dessus
  // et l'espace entre chaque chiffre est identique, téléphone et ordinateur.
  function ligneNums(titre, a, colonnes, arrivee, petit){
    a = a || [];
    var h = '<tr><th scope="row">'+titre+'</th>';
    if (!a.length) h += '<td class="pq-num-vide" colspan="'+colonnes+'">aucun</td>';
    else {
      h += a.map(function(n){ var hit = arrivee && arrivee.indexOf(Number(n)) >= 0;
        return '<td class="pq-num'+(hit?' pq-num-hit':'')+(petit?' pq-num-petit':'')+'"'+(petit?' style="font-size:12px;font-weight:400;color:#5B6B85"':(n === 'X' ? ' style="color:#8A6400;font-weight:900"' : ''))+'>'+esc(n)+'</td>'; }).join('');
      for (var i = a.length; i < colonnes; i++) h += '<td class="pq-num pq-num-vide" aria-hidden="true"></td>';
    }
    return h + '</tr>';
  }
  // colonnesForcees : même nombre de colonnes que les tableaux au-dessus,
  // pour que chaque chiffre tombe exactement sous celui du dessus.
  function tableauNums(lignes, colonnesForcees, arrivee){
    var colonnes = Math.max(colonnesForcees || 0, Math.max.apply(null, lignes.map(function(l){ return (l[1] || []).length; }).concat([1])));
    return '<div class="pq-nums-wrap"><table class="pq-nums"><colgroup><col class="pq-nums-libelle">' +
      Array(colonnes + 1).join('<col>') + '</colgroup><tbody>' +
      lignes.map(function(l){ return ligneNums(l[0], l[1], colonnes, arrivee, l[2]); }).join('') +
      '</tbody></table></div>';
  }

  // partie : rien = tout (page Pronos) ; 'saisie' = tableau de saisie seul ; 'quinte' = le reste (approches, cotes, rapports)
  // Visiteur non inscrit : cases cachées et invitation à l'inscription gratuite (niveaux d'accès du 04/12/2026)
  // 15/12/2026 : membre inscrit qui n'a pas encore joué ce jour-là : 3 premiers aussi, invitation à jouer (JOUER)
  var JOUER = false;
  function msgJouer(){ return '<div class="nt-jouer" style="background:#fff3cc;border:2px solid #c98a00;border-radius:10px;padding:9px 11px;margin:6px 0 10px"><b>🔒 Tu vois les 3 premiers.</b> Pour voir toute la sélection aujourd\'hui, joue ton Quinté+ au concours (30 secondes) ou une course à La Balançoire. Tout s\'ouvre aussitôt.<br><a class="btn" href="/concours.html" style="display:inline-block;margin-top:7px">🏆 Jouer mon Quinté+</a> <a href="/jeu.html" style="font-weight:700;margin-left:6px">🎯 La Balançoire</a></div>'; }
  function cadenas(n){ var h = ''; for (var i = 0; i < (n || 0); i++) h += '<span class="ch asso lock" title="' + (JOUER ? 'Joue ton Quinté+ pour le voir' : 'Réservé aux membres') + '">🔒</span>'; return h; }
  function invite(){ return JOUER ? msgJouer() : '<p class="note2">🔒 La sélection complète est réservée aux membres. <a href="/inscription.html">Inscription gratuite</a> · <a href="/inscription.html#connexion">se connecter</a></p>'; }
  function afficher(q, live, partie){
    if (!q) return '<p class="empty">Le Quinté du jour arrive.</p>';
    live = live && live.trouve ? live : null;
    var arr = q.arrivee || [], etat = '', raps = Object.keys(q.rapports || {}).map(function(k){ return { nom: k, euros: q.rapports[k] }; });
    var ex = [], variantes = null;
    if (live && live.arrivee.length && (live.definitive || !arr.length)) { ex = live.exaequo || []; variantes = live.variantes || null; arr = jusqua(live.arrivee, ex, 5); etat = live.definitive ? '' : 'provisoire'; if (live.rapports.length) raps = live.rapports; }
    var noms = {}; if (live) live.partants.forEach(function(p){ noms[p.n] = p; });
    // 29/12/2026 (Bruno) : une seule grille de colonnes pour toute la page.
    // Synthèse, perso, tableau A-D, croisements, citations, pondéré et
    // approches TCR/ALGO/PERSO partagent le même nombre de colonnes (celui
    // du classement le plus long), donc chaque chiffre est aligné sous
    // celui du dessus, espaces identiques, téléphone et ordinateur.
    // 29/12/2026 (Bruno) : calibrer les trois tableaux ensemble. La cote
    // midi compte aussi dans la grille commune : tableau des lignes,
    // tableau pondéré/synthèse/perso et tableau des approches (cote midi,
    // TCR, ALGO, PERSO) ont exactement le même nombre de colonnes, donc
    // la même largeur de case et chaque chiffre en face de celui du dessus.
    var midiDisponible = coteMidiDisponible(q.date);
    var nbCols = Math.max(8, (q.synthese || []).length + (q.masques || 0), (q.perso || []).length,
      (q.pondere || []).length, midiDisponible ? (q.ticketMidi || []).length : 0,
      midiDisponible ? (q.classementCoteMidi || []).length : 0,
      Math.max.apply(null, ['A','B','C','D'].map(function(L){ return ((q.lignes || {})[L] || []).length; }).concat([0])),
      Math.max.apply(null, ['TCR','ALGO','PERSO'].map(function(k){ return (((q.approches || {})[k] || {}).selection || []).length; }).concat([0])));
    function casesVides(n, balise){
      var v = ''; for (var i = n; i < nbCols; i++) v += balise === 'td'
        ? '<td class="pq-case-vide" aria-hidden="true"></td>'
        : '<span class="pq-vide" aria-hidden="true"></span>';
      return v;
    }
    var heure = live && live.heure ? new Date(live.heure).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Paris'}) : '';
    var h = '<p class="lead pq-course">Quinté+ du '+esc(q.date)+(live && live.libelle ? ' · '+esc(live.libelle) : '')+(heure?' · '+heure:'')+(q.partants?' · '+esc(q.partants)+' partants':'')+'</p>';
    if (arr.length){
      h += '<div class="arrivee"><b>Arrivée'+(etat?' <span class="prov">(provisoire)</span>':'')+'</b> '+arr.map(function(n){
        // rouge seulement sur un cheval cité dans nos lignes ou classements, jamais sur un cheval non cité
        var cite = ['A','B','C','D'].some(function(L){ return (q.lignes[L] || []).indexOf(n) >= 0; }) || [q.pondere, q.synthese, q.perso].some(function(t){ return (t || []).indexOf(n) >= 0; });
        return '<span class="ch'+(cite?' hit':'')+'">'+esc(n)+'</span>';
      }).join('')+'</div>'+noteEx(ex);
    }
    if (q.limite) {
      JOUER = !!q.jouer;
      if (partie === 'saisie') return JOUER ? msgJouer() : '<p class="note2">🔒 Le tableau de saisie est réservé aux membres. <a href="/inscription.html">Inscription gratuite</a></p>';
      // visiteur : les 3 premiers de la synthèse N-TURF, le reste caché
      h += '<section class="pq-hero" id="pq-synthese"><h2>Synthèse N-TURF</h2>' + (q.synthese && q.synthese.length ? '<div class="sel pq-gros pq-aligne" style="--pq-cols:'+nbCols+'"><span class="pq-vide" aria-hidden="true"></span>'+q.synthese.map(function(n, i){ return '<span class="ch piv'+(arr.indexOf(n)>=0?' hit':'')+'" style="position:relative">'+esc(n)+petitPlaceQ(rangsApproche(q, 'SYNTHESE', q.synthese.length + (q.masques || 0))[i])+'</span>'; }).join('')+cadenas(q.masques)+casesVides(q.synthese.length + (q.masques || 0))+'</div>' : '<p class="empty">La synthèse arrive.</p>') + '</section>';
      h += JOUER ? msgJouer() : '<p class="note2">🔒 Le tableau de saisie, les classements, les approches (TCR, ALGO…), les études et la sélection complète sont réservés aux membres. <a href="/inscription.html">Inscription gratuite</a> · <a href="/inscription.html#connexion">se connecter</a></p>';
      if (raps.length) h += '<h3>Rapports (pour 1 €)</h3><table class="rap">'+raps.map(function(r, i, T){ return '<tr><td>'+esc(nomRap(T, r))+'</td><td>'+euros(r.euros)+'</td></tr>'; }).join('')+'</table>';
      return h;
    }
    // Alerte ⚡ de Bruno du 30/12/2026 : le n°5 Fève dans le Quinté+ de
    // Deauville. Marque seule, sans explication, membres participants.
    var alerteBruno = (q.date === '30/12/2026') ? [5] : [];
    if (alerteBruno.length) h += '<p class="sub">⚡ <b>Alerte N-TURF de Bruno</b> : ' + alerteBruno.map(function(n){ return '<span class="ch bleu">' + esc(n) + '<i class="eclair" title="Alerte N-TURF de Bruno">⚡</i></span>' + (noms[n] ? ' ' + esc(noms[n].nom) : ''); }).join('') + ' — aucune promesse de gain.</p>';
    var mc = meilleuresCases(q);
    // 29/12/2026 (Bruno) : plus de synthèse ni de Pronos Perso en en-tête,
    // ils sont déjà dans le tableau « Le pondéré, la synthèse et le perso »
    // plus bas : une seule fois dans la page, vision d'ensemble sans
    // répétition. Le visiteur limité garde son bloc du haut, lui seul.
    // 29/12/2026 (Bruno) : le tableau A B C D seul d'abord, les croisements juste dessous,
    // puis seulement le pondéré, la synthèse et le perso, pour que les gens comprennent
    // que c'est ce tableau qui génère TCR et ALGO.
    // Croisements toujours là dès que les lignes A-D sont là, recalculés dans la page
    // si le Quinté en ligne ne les porte pas.
    if ((!q.citations || !q.communs) && q.lignes && (q.lignes.A || []).length) {
      var uniq2 = function(a){ return a.filter(function(n,i){ return a.indexOf(n) === i; }); };
      var crois = function(X, Y){ X = X || []; Y = Y || []; var com = uniq2(X.filter(function(n){ return Y.indexOf(n) >= 0; }));
        var reste = uniq2(X.concat(Y).filter(function(n){ return com.indexOf(n) < 0; })).sort(function(a,b){ return a-b; });
        var liste = com.concat(reste);
        return { liste: liste, rang4: com.map(function(n){ return liste[liste.indexOf(n)+4]; }).filter(Boolean) }; };
      var toutes = [].concat(q.lignes.A||[], q.lignes.B||[], q.lignes.C||[], q.lignes.D||[]), ordre2 = uniq2(toutes);
      var compte2 = {}; toutes.forEach(function(n){ compte2[n] = (compte2[n]||0)+1; });
      if (!q.citations) q.citations = { une: ordre2.filter(function(n){ return compte2[n]===1; }),
        doublons: ordre2.filter(function(n){ return compte2[n]===2; }),
        plus: ordre2.filter(function(n){ return compte2[n]>=3; }).map(function(n){ return {n:n, fois:compte2[n]}; }) };
      if (!q.communs) { var ab2 = crois(q.lignes.A, q.lignes.B), cd2 = crois(q.lignes.C, q.lignes.D);
        q.communs = { ab: ab2.liste, abR4: ab2.rang4, cd: cd2.liste, cdR4: cd2.rang4, tierce: [] }; }
    }
    function blocCroisements(){
      if (!q.citations && !q.communs) return '';
      var b = '<details class="pq-details" id="pq-citations"' + attributDetails('pq-citations', true) + '><summary>Citations et croisements</summary>';
      if (q.communs){
        var m = q.communs;
        // 30/12/2026 (Bruno) : X délimiteur après les chevaux communs,
        // seulement s'il y a un commun, sinon ligne inchangée.
        var avecX = function(liste, X, Y){
          liste = liste || []; X = X || []; Y = Y || [];
          if (!liste.length || liste.indexOf('X') >= 0) return liste;
          var communs = X.filter(function(n, i){ return X.indexOf(n) === i && Y.indexOf(n) >= 0; });
          if (!communs.length || liste.length <= communs.length) return liste;
          return liste.slice(0, communs.length).concat(['X'], liste.slice(communs.length));
        };
        b += '<p class="pq-mini-titre">Croisements</p>' + tableauNums([
          ['Croisement A et B', avecX(m.ab, (q.lignes || {}).A, (q.lignes || {}).B)],
          ['Croisement A et B · Rang+4', m.abR4],
          ['Croisement C et D', avecX(m.cd, (q.lignes || {}).C, (q.lignes || {}).D)],
          ['Croisement C et D · Rang+4', m.cdR4],
          ['Tiercé champ réduit', (m.tierce && m.tierce.length > 1 ? [m.tierce[0], 'X'].concat(m.tierce.slice(1)) : m.tierce)]
        ], nbCols, arr);
      }
      if (q.citations){
        var c = q.citations;
        var lignesCitations = [
          ['Cités 1 fois', c.une],
          ['Doublons (2 fois)', c.doublons]
        ];
        if (c.plus.length) {
          lignesCitations.push(['3 fois ou plus · Cheval', c.plus.map(function(x){ return x.n; })]);
          // 29/12/2026 (Bruno) : le nombre de fois cités en plus petit, pas en gras.
          lignesCitations.push(['3 fois ou plus · Fois', c.plus.map(function(x){ return x.fois + 'x'; }), 'petit']);
        }
        b += '<p class="pq-mini-titre">Citations</p>' + tableauNums(lignesCitations, nbCols, arr);
      }
      return b + '</details>';
    }
    // 29/12/2026 (Bruno) : les cases en couleur appartiennent au tableau A B C D,
    // elles n'ont rien à faire avec le pondéré : légende et chevaux par place
    // juste sous le tableau, avant les croisements et le pondéré.
    function blocCouleurs(){
      if (!mc.parPlace.length) return '';
      var b = '<details class="pq-details" id="pq-couleurs"' + attributDetails('pq-couleurs', false) + '><summary>Les cases en couleur du tableau et les chevaux par place, à ouvrir au choix</summary>';
      b += '<p class="note2">Les cases soutenues en bleu marine doux sont les meilleures cases du tableau ; le petit chiffre doré en bas à droite de la case indique la place concernée, de 1 à 5. Une seule famille de couleurs, bleu marine et doré fin.</p>';
      b += '<p class="note2">Les chevaux par place, du meilleur au moins bon (3 au moins) :</p>' +
        tableauNums(mc.parPlace.map(function(a, p){ return [['1er','2e','3e','4e','5e'][p], a]; }), nbCols, arr) + '</details>';
      return b;
    }
    if (partie !== 'quinte') {
    h += '<h3 class="pq-titre" id="pq-lignes">Le tableau A · B · C · D</h3>';
    h += '<p class="note2">C\'est ce tableau qui génère <b>TCR</b> et <b>ALGO</b>. Les cases soutenues sont les meilleures cases du tableau ; le petit chiffre doré en bas à droite de la case indique la place concernée, de 1 à 5.</p>';
    h += '<div class="pq-tableau"><table class="saisie">';
    ['A','B','C','D'].forEach(function(L){
      var a = q.lignes[L] || []; if (!a.length) return;
      h += '<tr class="lig"><th>Ligne '+L+'</th>'+a.map(function(n, k){
        var hit = arr.indexOf(n) >= 0, place = mc.couleurs[L + k];
        return '<td class="'+(hit?'arr':'')+(place?' col':'')+'"'+(place ? ' style="position:relative;background:linear-gradient(180deg,#DBE7F6,#BFD2EC);color:#174A8B' + (hit ? ';box-shadow:inset 0 0 0 1.5px #174A8B' : '') + '"' : (hit ? ' style="box-shadow:inset 0 0 0 1.5px #174A8B"' : ''))+'>'+esc(n)+(place ? petitPlaceQ(place) : '')+'</td>';
      }).join('')+casesVides(a.length, 'td')+'</tr>';
    });
    h += '</table></div>';
    h += blocCouleurs();
    h += blocCroisements();
    var TCL = touchesClassements(q, arr, raps, variantes), tcl = {}; TCL.forEach(function(t){ tcl[t.titre] = 1; });
    h += '<h3 class="pq-titre" id="pq-classements">Le pondéré, la synthèse et le perso</h3><p class="note2">Le petit chiffre doré en bas à droite de chaque case indique son rang de force dans sa ligne, selon les scores réels de cette ligne : 1 pour la case la plus forte, puis 2, 3 et ainsi de suite, sans suivre simplement l’ordre d’écriture.</p><div class="pq-tableau"><table class="saisie">';
    [['Classement pondéré', q.pondere, '', 'PONDERE'], ['Synthèse', q.synthese, 'syn', 'SYNTHESE'], ['Pronos Perso', q.perso, '', 'PERSO']].forEach(function(r){
      if (!r[1] || !r[1].length) return;
      var rangsForce = rangsApproche(q, r[3], r[1].length);
      h += '<tr class="'+(r[2]||'bas')+'"'+(tcl[r[0]] ? ' style="outline:3px solid #174A8B;outline-offset:-2px"' : '')+'><th>'+r[0]+'</th>'+r[1].map(function(n, i){
        var arrive = arr.indexOf(n) >= 0;
        return '<td'+(arrive?' class="hit"':'')+(r[3] ? ' style="position:relative;' + styleApproche(q, r[3], i, r[1].length) + (arrive ? ';box-shadow:inset 0 0 0 1.5px #174A8B' : '') + '"' : '')+'>'+esc(n)+petitPlaceQ(rangsForce[i])+'</td>';
      }).join('')+casesVides(r[1].length, 'td')+'</tr>';
    });
    h += '</table></div>';
    h += cpcQuinte(q.date, arr, nbCols);
    if (TCL.length && !etat) h += '<div style="border:2px solid #174A8B;border-radius:10px;padding:6px 9px;margin:7px 0;background:#EEF4FB"><b style="color:#174A8B">🎯 Ce qu\'ont touché nos classements</b>'+TCL.map(function(t){ return '<div style="margin-top:4px"><b>'+esc(t.titre)+'</b> : '+t.touches.map(function(x){ return x.jeu+' '+(x.ordre ? 'dans l\'ordre' : 'dans le désordre')+(x.euros ? ' <b>'+euros(x.euros)+'</b> pour 1 €' : ''); }).join(' · ')+'</div>'; }).join('')+'</div>';
    }
    if (partie === 'saisie') return h;
    var approches = ['TCR', 'ALGO', 'PERSO'].filter(function(k){ return q.approches && q.approches[k] && q.approches[k].selection && q.approches[k].selection.length; });
    var ligneMidi = midiDisponible
      ? ((q.ticketMidi && q.ticketMidi.length) ? q.ticketMidi : (q.classementCoteMidi || []))
      : [];
    if (approches.length || ligneMidi.length || !midiDisponible) {
      var nbColonnes = Math.max(ligneMidi.length, Math.max.apply(null, approches.map(function(k){ return q.approches[k].selection.length; }).concat([0])));
      h += '<h3 class="pq-titre" id="pq-approches">Les approches</h3>';
      h += '<p class="note2"><b>Lecture des cases :</b> une seule couleur bleu marine doux, plus soutenue quand la case est forte, plus claire quand elle est faible. <b>Contour bleu foncé :</b> cheval à l’arrivée. Le petit chiffre doré en bas à droite de chaque case indique son rang de force dans sa ligne, selon les scores réels de cette ligne, et pour la cote midi selon les cotes réelles du midi : 1 pour la case la plus forte. Aucune promesse de gain.</p>';
      h += '<div class="pq-tableau"><table class="saisie pq-approches-table"><tbody>';
      if (ligneMidi.length || !midiDisponible) {
        var rangsMidi = ligneMidi.length ? rangsCoteMidi(q, ligneMidi) : [];
        h += '<tr class="pq-approche-ligne"><th>Cote midi</th>' + ligneMidi.map(function(n, i){
          var arrive = arr.indexOf(n) >= 0;
          return '<td class="' + (arrive ? 'hit' : '') + '" title="Cote midi, force n°' + rangsMidi[i] + ' dans la ligne" style="position:relative;' + styleCoteMidi(q, ligneMidi, i) + (arrive ? ';box-shadow:inset 0 0 0 1.5px #174A8B' : '') + '">' + esc(n) + petitPlaceQ(rangsMidi[i]) + '</td>';
        }).join('');
        for (var vm = ligneMidi.length; vm < Math.max(nbColonnes, nbCols); vm++) h += '<td class="pq-case-vide" aria-hidden="true"></td>';
        h += '</tr>';
      }
      approches.forEach(function(k){
        var a = q.approches[k], total = a.selection.length, rangsForce = rangsApproche(q, k, total);
        h += '<tr class="pq-approche-ligne pq-approche-' + k.toLowerCase() + '"><th>' + k + '</th>' + a.selection.map(function(n, i){
          var arrive = arr.indexOf(n) >= 0;
          return '<td class="' + (arrive ? 'hit' : '') + '" title="' + k + ', force n°' + rangsForce[i] + ' dans la ligne" style="position:relative;' + styleApproche(q, k, i, total) + (arrive ? ';box-shadow:inset 0 0 0 1.5px #174A8B' : '') + '">' + esc(n) + petitPlaceQ(rangsForce[i]) + '</td>';
        }).join('');
        for (var v = total; v < Math.max(nbColonnes, nbCols); v++) h += '<td class="pq-case-vide" aria-hidden="true"></td>';
        h += '</tr>';
      });
      h += '</tbody></table></div>';
    }
    if (partie === 'quinte') h += blocCroisements();
    // 29/12/2026 (Bruno) : sous les approches, les partants comme sur les
    // pages de journaux : numéro, cheval, driver ou jockey, entraîneur,
    // musique et cote du matin, en tableau compact pleine largeur.
    var cotesMatin = {}; (q.cotes || []).forEach(function(c){ cotesMatin[c.n] = c.cote; });
    var cotesMidi = {}; if (midiDisponible) (q.cotesMidi || []).forEach(function(c){ cotesMidi[c.n] = c.cote; });
    var aCotesMidi = Object.keys(cotesMidi).length > 0;
    if (live && live.partants && live.partants.length){
      var trotQ = /ATTELE|MONTE/.test(live.discipline || '');
      // 29/12/2026 (Bruno, maquette fidèle validée) : partants comme un
      // journal, fond blanc et gris très pâle en alternance, sans colorer
      // toute la ligne. Le fin trait bleu à gauche et la pastille
      // « Synthèse n°… » à côté du nom indiquent la place dans la synthèse.
      var rangSynthese = {};
      (q.synthese || []).forEach(function(n, i){ if (rangSynthese[n] === undefined) rangSynthese[n] = i; });
      h += '<section id="pq-cotes"><h3 class="pq-titre">Les partants</h3>' +
        '<p class="note2"><b>Lecture des lignes :</b> tableau comme un journal, blanc et gris très pâle. Le trait bleu à gauche et la pastille indiquent la place dans la synthèse, sans colorer toute la ligne.</p>' +
        '<div class="pq-partants-wrap"><table class="pq-partants"><thead><tr><th>N°</th><th>Cheval</th><th>'+(trotQ ? 'Driver' : 'Jockey')+'</th><th>Entraîneur</th><th>Musique</th><th>'+(aCotesMidi ? 'Cote du midi' : 'Cote du matin')+'</th></tr></thead><tbody>' +
        live.partants.slice().sort(function(a,b){ return a.n - b.n; }).map(function(p){
          var det = [];
          if (trotQ) { if (p.fer) det.push(p.fer); if (p.recul) det.push('+'+p.recul+' m'); }
          else { if (p.poids) det.push(String(p.poids).replace('.', ',')+' kg'); if (p.corde) det.push('corde '+p.corde); }
          if (p.oeil) det.push(p.oeil);
          var cote = (aCotesMidi && cotesMidi[p.n] !== undefined) ? cotesMidi[p.n] : cotesMatin[p.n] !== undefined ? cotesMatin[p.n] : (p.cote ? String(p.cote).replace('.', ',') : '');
          var rangS = rangSynthese[p.n], dansSynthese = rangS !== undefined && !p.np;
          var classeLigne = (p.np ? 'np' : '') + (dansSynthese ? (p.np ? ' ' : '') + 'pq-partant-syn' : '');
          var styleTrait = dansSynthese ? ' style="box-shadow:inset 5px 0 0 ' + fondApprocheUni(q, 'SYNTHESE', rangS, (q.synthese || []).length) + '"' : '';
          return '<tr'+(classeLigne ? ' class="'+classeLigne+'"' : '')+'><td class="pq-pn"'+styleTrait+'>'+esc(p.n)+'</td><td class="pq-pnom">'+(alerteBruno.indexOf(p.n)>=0?'<span title="Alerte N-TURF de Bruno">⚡</span> ':'')+(window.lienCheval ? lienCheval(p.nom) : esc(p.nom))+(p.np?' (NP)':'')+(dansSynthese?' <small class="pq-syn-rang">Synthèse n°'+(rangS + 1)+'</small>':'')+(p.age?' <small>'+esc(p.sexe)+esc(p.age)+'</small>':'')+(det.length?' <small>'+esc(det.join(' · '))+'</small>':'')+'</td><td class="pq-drv" title="'+esc(p.monte || '')+'">'+(p.monte ? lienPro('jockey', p.monte) : '')+'</td><td class="pq-entr" title="'+esc(p.entr || '')+'">'+(p.entr ? lienPro('entraineur', p.entr) : '')+'</td><td class="pq-mus">'+esc(p.musique || '')+'</td><td class="pq-pcote">'+esc(cote)+'</td></tr>';
        }).join('') + '</tbody></table></div></section>';
    } else if (q.cotes && q.cotes.length){
      h += '<section id="pq-cotes"><h3 class="pq-titre">Cotes du matin</h3><table class="rap cotes">'+q.cotes.map(function(c){ var p = noms[c.n]; return '<tr'+(p && p.np ? ' class="np"' : '')+'><td><b>'+c.n+'</b> '+(p ? (window.lienCheval ? lienCheval(p.nom) : esc(p.nom))+(p.np?' (NP)':'') : '')+'</td><td>'+esc(c.cote)+'</td></tr>'; }).join('')+'</table></section>';
    }
    if (raps.length){
      h += '<section class="pq-bloc"><h3 class="pq-titre">Rapports (pour 1 €)</h3><table class="rap">'+raps.map(function(r, i, T){ return '<tr><td>'+esc(nomRap(T, r))+'</td><td>'+euros(r.euros)+'</td></tr>'; }).join('')+'</table></section>';
    }
    return h;
  }
  function chargerQuinte(q, fin){
    if (!q || !q.date) return fin(null);
    fetch('/api/pmu/quinte?date='+encodeURIComponent(q.date)).then(function(r){ return r.json(); }).then(fin).catch(function(){ fin(null); });
  }

  // ===== Course par course (feuille « Saisie Journaux ») =====
  function nums(v){
    if (v === null || v === undefined || v === '') return [];
    if (typeof v === 'number') return [Math.round(v)];
    return String(v).split(/[^0-9]+/).filter(Boolean).map(function(x){ return parseInt(x,10); });
  }
  function hippo(h){
    h = String(h||'').trim(); if (!h) return '';
    if (/^vincennes$/i.test(h)) return 'Paris-Vincennes';
    return h.toLowerCase().replace(/(^|[\s-])([a-zà-ÿ])/g, function(m,a,b){ return a + b.toUpperCase(); });
  }
  var RAP = ['Gagnant','Placé 1er','Placé 2e','Placé 3e','Couplé gagnant','Couplé placé 1-2','Couplé placé 1-3','Couplé placé 2-3','Trio','Multi 4','Multi 5','Multi 6','Multi 7','Super 4'];
  // feuille : « Saisie Journaux » (la journée en cours) ou « Saisie Demain » (préparée la veille)
  function lireCpc(wb, feuille){
    feuille = feuille || 'Saisie Journaux';
    var ws = wb.Sheets[feuille];
    if (!ws) throw new Error("La feuille « " + feuille + " » est introuvable : est-ce bien ton fichier course par course ?");
    var reunions = [], date = '';
    for (var r = 1; r <= 400; r++){
      var a = val(ws, 'A'+r);
      if (!(a && /^RÉUNION/i.test(String(a)))) continue;
      var h = hippo(val(ws, 'G'+r));
      if (!date) date = dateFr(val(ws, 'C'+r));
      var re = { nom: String(a).replace(/^RÉUNION/i,'Réunion'), hippodrome: h, brut: String(val(ws, 'G'+r)||'').trim(), discipline: val(ws,'I'+r) || '', courses: [] };
      // Alerte ⚡ N-TURF (11/12/2026)
      var JRN = {}; JRN[['Par','is Tu','rf'].join('')] = 0; JRN[['Ze','turf'].join('')] = 1; JRN[['Ge','ny'].join('')] = 2; var choixJ = String(val(ws, 'C'+(r+1)) || '');
      var jSel = Object.keys(JRN).filter(function(j){ return choixJ.indexOf(j) >= 0; });
      for (var k = 0; k < 10; k++){
        var b = r + 2 + k*8;
        var lab = val(ws, 'A'+b); if (!lab) continue;
        var c = {
          course: String(lab).trim(),
          synthese: rangee(ws, b+4, 'C', 'J'),
          // citations du fichier de Bruno
          sources: { a: rangee(ws, b, 'C', 'J'), b: rangee(ws, b+1, 'C', 'J'), c: rangee(ws, b+2, 'C', 'J'), coeur: rangee(ws, b+3, 'C', 'J') },
          choix: rangee(ws, b+3, 'C', 'J'),
          notes: nums(val(ws, 'L'+(b+1))).concat(nums(val(ws, 'M'+(b+1)))),
          arrivee: rangee(ws, b+5, 'C', 'G'),
          rapports: {}
        };
        c.alerte = [];
        if (jSel.length === 2) {
          var la = rangee(ws, b + JRN[jSel[0]], 'C', 'J'), lb = rangee(ws, b + JRN[jSel[1]], 'C', 'J');
          if (la.length && lb.length) {
            var orph = la.filter(function(n){ return lb.indexOf(n) < 0; }).concat(lb.filter(function(n){ return la.indexOf(n) < 0; }));
            if (orph.length === 1) c.alerte.push({ n: orph[0], t: 'o' });
            if (la.length >= 4 && lb.length >= 4 && la[3] === lb[3]) c.alerte.push({ n: la[3], t: '4' });
          }
        }
        RAP.forEach(function(nom, i){ var v = rapport(ws, COLS[2+i] + (b+7)); if (v !== null) c.rapports[nom] = v; });
        // Synthèse N-TURF recalculée à la lecture du fichier. Provenance et méthode : internes, jamais affichées.
        if (c.sources.a.length && c.sources.b.length) {
          var rg = function(L, n){ var i = L.indexOf(n); return i < 0 ? 9 : i + 1; };
          var tous = c.sources.a.concat(c.sources.b).filter(function(n, i, t){ return t.indexOf(n) === i; });
          c.syntheseExcel = c.synthese;
          c.synthese = tous.map(function(n){ var ra = rg(c.sources.a, n), rb = rg(c.sources.b, n);
            return { n: n, m: Math.min(ra, rb), f: (ra < 9 ? 1 : 0) + (rb < 9 ? 1 : 0), s: ra + rb }; })
            .sort(function(x, y){ return x.m - y.m || y.f - x.f || x.s - y.s || x.n - y.n; }).slice(0, 8).map(function(x){ return x.n; });
        }
        // 29/12/2026 (Bruno : synthèse de Cagnes-sur-Mer absente, « la
        // synthèse arrive ») : une course ne compte que si elle contient
        // de vrais classements, un choix, des notes, une arrivée ou des
        // rapports. Une ancienne ligne « Synthèse (auto) » restée dans un
        // bloc vide n'est jamais publiée comme si elle était du jour.
        var utile = c.sources.a.length || c.sources.b.length || c.sources.c.length || c.sources.coeur.length
          || c.choix.length || c.notes.length || c.arrivee.length || Object.keys(c.rapports).length;
        if (!c.sources.a.length && !c.sources.b.length) c.synthese = [];
        if (utile) re.courses.push(c);
      }
      // Une réunion remplie est gardée même si la case hippodrome est
      // restée vide dans le fichier : le serveur la rattache par son
      // numéro de réunion et remet le nom juste d'après le programme.
      if (re.courses.length) reunions.push(re);
    }
    if (!reunions.length) throw new Error('Aucune réunion remplie dans la feuille ' + feuille + '.');
    // Historique pour les statistiques : feuille « Archive Journaux »
    var archive = [], wa = wb.Sheets['Archive Journaux'];
    if (wa && wa['!ref']) {
      var rg = XLSX.utils.decode_range(wa['!ref']), col = {};
      for (var c = rg.s.c; c <= rg.e.c; c++){ var hd = wa[XLSX.utils.encode_cell({r: 0, c: c})]; if (hd && hd.v) col[String(hd.v).trim()] = c; }
      var cell = function(r, nom){ var cc = col[nom]; if (cc === undefined) return null; var x = wa[XLSX.utils.encode_cell({r: r, c: cc})]; return x ? x.v : null; };
      var nb = function(v){ return typeof v === 'number' ? Math.round(v) : (typeof v === 'string' && /^\d+$/.test(v.trim()) ? parseInt(v, 10) : null); };
      var rap = function(v){ return typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? v.trim() : null); };
      for (var r = 1; r <= rg.e.r; r++){
        var dv = cell(r, 'Date'); if (!dv) continue;
        var syn = [], arr = [];
        for (var i = 1; i <= 8; i++){ var n1 = nb(cell(r, 'Synthèse ' + i)); if (n1) syn.push(n1); }
        for (var j = 1; j <= 4; j++){ var n2 = nb(cell(r, 'Arrivée ' + j)); if (n2) arr.push(n2); }
        if (!syn.length || arr.length < 2) continue;
        archive.push({ d: dateFr(dv), h: hippo(cell(r, 'Hippodrome')), di: cell(r, 'Discipline') || 'Autre', c: String(cell(r, 'Course') || ''), s: syn, a: arr,
          g: rap(cell(r, 'Rapport Gagnant')), p: [rap(cell(r, 'Rapport Placé 1er')), rap(cell(r, 'Rapport Placé 2e')), rap(cell(r, 'Rapport Placé 3e'))],
          cg: rap(cell(r, 'Couplé gagnant')), t: rap(cell(r, 'Trio')), m4: rap(cell(r, 'Multi 4')), s4: rap(cell(r, 'Super 4')) });
      }
    }
    var reperes = [], wr = wb.Sheets['Repérés'];
    if (wr) for (var i = 2; i <= 3000; i++){ var nm = val(wr, 'A'+i); if (nm) reperes.push(String(nm).trim()); }
    return { date: date, reunions: reunions, reperes: reperes, archive: archive };
  }
  function cle(n){ return String(n||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,''); }
  var SEL = {}, LEG = false;
  function afficherCpc(d, onglet, live){
    if (d && d.limite) JOUER = !!d.jouer;
    if (!d || !d.reunions || !d.reunions.length) return '<p class="empty">La synthèse arrive.</p>';
    live = live || {};
    var rep = {}; (d.reperes || []).forEach(function(n){ rep[cle(n)] = 1; });
    var h = '<p class="lead">Course par course du '+esc(d.date)+'</p>';
    var bcj = d.bilanCoeurJoueurs;
    if (bcj) { var bp = bcj.periodes || {}, bm = bp.mois || {coeurs:0,gagnants:0,dansLes3:0,courus:0}, ba = bp.annee || bm, bmp = bp.moisPrecedent || {}, bap = bp.anneePrecedente || {};
      h += '<p class="sub">💛 <b>Cœur des joueurs, ce mois-ci reparti à zéro</b> : '+bm.coeurs+' cœur'+(bm.coeurs>1?'s':'')+' · '+bm.gagnants+' gagnant'+(bm.gagnants>1?'s':'')+' · '+bm.dansLes3+' dans les 3'+(bm.courus?' (sur '+bm.courus+' couru'+(bm.courus>1?'s':'')+')':'')+' · cette année : '+ba.coeurs+' cœurs, '+ba.gagnants+' gagnants — aucune promesse de gain.<br><small>📁 Archives : mois passé '+ (bmp.coeurs||0) +' cœurs, '+ (bmp.gagnants||0) +' gagnants · année passée '+ (bap.coeurs||0) +' cœurs, '+ (bap.gagnants||0) +' gagnants · historique complet '+bcj.coeurs+' cœurs.</small></p>'; }
    h += '<details class="legcpc"'+(LEG?' open':'')+'><summary>ⓘ Comment lire nos pronostics ?</summary><ul>'+
      '<li><span class="ch piv">5</span> notre synthèse en bleu marine doux, les 3 premiers plus soutenus, puis la suite de plus en plus claire, chiffres toujours en bleu marine</li>'+
      '<li><span class="ch">5<i class="cc">❤</i></span> coup de cœur de Bruno</li>'+
      '<li><span class="ch">5<i class="cc">💛</i></span> Cœur des joueurs</li>'+
      '<li><span class="ch">5<i class="st">★</i></span> étoile rouge : cheval noté par Bruno</li>'+
      '<li><span class="ch">5<i class="rb">★</i></span> étoile bleue : cheval repéré (suivi des courses)</li>'+
      '<li><span class="ch">5<i class="eclair">⚡</i></span> alerte N-TURF de Bruno</li>'+
      '<li><span class="ch bleu">5</span> « Hors synthèse » : coups de cœur, notes et repérés qui ne sont pas dans la synthèse</li>'+
      '<li><span class="ch hit">5</span> en rouge : cheval de notre pronostic arrivé dans les 4 premiers</li>'+
      '<li class="sans"><span class="btnex couru">3</span> course déjà courue · <span class="btnex on">4</span> course affichée</li>'+
      '<li class="sans">Bilan de la synthèse par discipline : <a href="/stats.html#cpc">Statistiques</a> (aucune promesse de gain)</li>'+
      '<li class="sans">Partants : <b class="fer">D4</b> déferré des 4 pieds, <b class="fer">DA</b> des antérieurs, <b class="fer">DP</b> des postérieurs, <b class="fer">PA / PP / P4</b> protégé ; « Ferré » = pas de déferrage ; <b class="rec">+25 m</b> = recul</li>'+
      '</ul></details>';
    h += '<nav class="tabs inner">';
    d.reunions.forEach(function(re, i){ h += '<a href="#" data-r="'+i+'" class="'+(i===(onglet||0)?'on':'')+'">'+esc(re.hippodrome || re.nom || 'Réunion')+'</a>'; });
    h += '</nav>';
    d.reunions.forEach(function(re, i){
      var L = live[i] && live[i].trouve ? live[i] : null;
      var infos = re.courses.map(function(c){
        var num = parseInt(String(c.course).replace(/\D/g,''), 10);
        var lc = L ? (L.courses || []).filter(function(x){ return x.num === num; })[0] : null;
        var arr = c.arrivee.slice(0,4), etat = '', raps = Object.keys(c.rapports).map(function(k){ return {nom:k, euros:c.rapports[k]}; });
        if (lc && lc.arrivee.length && (lc.definitive || !arr.length)) {
          arr = jusqua(lc.arrivee, lc.exaequo, 4); etat = lc.definitive ? '' : 'provisoire';
          if (lc.rapports.length) raps = lc.rapports;
        }
        var parts = lc ? lc.partants : [];
        var repNums = parts.filter(function(p){ return rep[cle(p.nom)]; }).map(function(p){ return p.n; });
        return { c: c, lc: lc, arr: arr, etat: etat, raps: raps, parts: parts, repNums: repNums };
      });
      h += '<div class="reu" data-r="'+i+'"'+(i===(onglet||0)?'':' hidden')+'>';
      // Une seule course affichée à la fois : celle choisie, sinon la prochaine à courir
      var sel = SEL[i];
      if (sel === undefined || sel >= infos.length) { sel = 0; for (var q = 0; q < infos.length; q++) { if (!infos[q].arr.length) { sel = q; break; } sel = q; } }
      h += '<div class="cbtn">'+infos.map(function(x, j){ return '<a href="#" data-r="'+i+'" data-c="'+j+'" class="'+(x.arr.length?'couru':'')+(j===sel?' on':'')+'">'+esc(x.c.course.replace('C',''))+'</a>'; }).join('')+'</div>';
      infos.forEach(function(x, j){
        var c = x.c, top = x.arr;
        var AL = {}; (c.alerte || []).forEach(function(x){ AL[x.n] = x.t === 'o' ? 'Alerte N-TURF de Bruno' : 'Alerte N-TURF de Bruno'; });
        function marques(n){ return (AL[n]?'<i class="eclair" title="'+esc(AL[n])+'">⚡</i>':'') + (c.choix.indexOf(n)>=0?'<i class="cc">❤</i>':'') + ((c.coeurJoueurs||[]).indexOf(n)>=0?'<i class="cc" title="Cœur des joueurs">💛</i>':'') + (c.notes.indexOf(n)>=0?'<i class="st">★</i>':'') + (x.repNums.indexOf(n)>=0?'<i class="rb">★</i>':''); }
        var heure = x.lc && x.lc.heure ? new Date(x.lc.heure).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Paris'}) : '';
        var DISC = {ATTELE:'Trot attelé', MONTE:'Trot monté', PLAT:'Plat', HAIE:'Haies', STEEPLECHASE:'Steeple-chase', CROSS:'Cross'};
        var disc = x.lc && DISC[x.lc.discipline] ? DISC[x.lc.discipline] : re.discipline;
        h += '<div class="crs" id="c'+i+'-'+j+'"'+(j===sel?'':' hidden')+'><h3>'+esc(c.course)+' <small>'+esc([heure, disc].filter(Boolean).join(' · '))+'</small></h3>';
        if (x.lc) {
          var CORDE = {CORDE_GAUCHE:'corde à gauche', CORDE_DROITE:'corde à droite'};
          var nbp = (x.lc.partants || []).filter(function(p){ return !p.np; }).length;
          var inf = [x.lc.distance ? x.lc.distance + ' m' : '', x.lc.allocation ? Math.round(x.lc.allocation).toLocaleString('fr-FR') + ' €' : '', CORDE[x.lc.corde] || '', nbp ? nbp + ' partants' : ''].filter(Boolean);
          h += '<div class="prixc">'+(x.lc.libelle ? '<b>'+esc(x.lc.libelle)+'</b>' : '')+(inf.length ? '<span>'+esc(inf.join(' · '))+'</span>' : '')+
            (x.lc.conditions ? '<details><summary>Conditions de la course</summary><p>'+esc(x.lc.conditions)+'</p></details>' : '')+'</div>';
        }
        // Lien vers la course dans La Balançoire (jeu virtuel)
        var ncrs = parseInt(String(c.course).replace(/\D/g,''), 10), jIso = String(d.date || '').split('/').reverse().join('-');
        if (L && L.reunion && /^\d{4}-\d{2}-\d{2}$/.test(jIso)) h += '<a class="pmlien" data-pm="'+L.reunion+'-'+ncrs+'" data-j="'+jIso+'" href="/jeu.html#course/'+jIso+'/'+L.reunion+'/'+ncrs+'">🎯 Donne ton prono sur cette course (La Balançoire)</a>';
        h += ' <a class="eqlien" href="https://www.equidia.fr" target="_blank" rel="noopener" style="display:inline-block;margin:0 0 10px;font-size:14px;font-weight:700;color:#174A8B">▶ Voir les courses en direct (Equidia, gratuit)</a>';
        if (!c.synthese.length) h += '<p class="empty">La synthèse arrive.</p>';
        // les 3 premiers en grand, les associés en cases aux 3/4 (04/12/2026) ; visiteur : cases cachées 🔒
        else h += '<div class="sel">'+c.synthese.map(function(n, k){
          var clairCpc = Math.min(90, 62 + k * 4);
          return '<span class="ch '+(k < 3 ? 'piv' : 'asso')+(top.indexOf(n)>=0?' hit':'')+'" style="'+(top.indexOf(n)>=0?'background:#fff;color:#174A8B;border:2px solid #174A8B':'background:linear-gradient(180deg,hsl(214,48%,'+Math.min(96, clairCpc + 5)+'% ),hsl(214,48%,'+clairCpc+'%));color:#174A8B;border-color:#AFC3E2')+'">'+esc(n)+marques(n)+'</span>';
        }).join('')+cadenas(c.masques)+'</div>'+(c.masques ? invite() : '');
        var hors = c.choix.concat(c.notes).concat(c.coeurJoueurs||[]).concat(x.repNums).concat(Object.keys(AL).map(Number)).filter(function(n, k, t){ return c.synthese.indexOf(n) < 0 && t.indexOf(n) === k; });
        if (hors.length) h += '<p class="sub">Hors synthèse : '+hors.map(function(n){ return '<span class="ch bleu'+(top.indexOf(n)>=0?' hit':'')+'">'+esc(n)+marques(n)+'</span>'; }).join('')+'</p>';
        if (top.length) h += '<div class="arrivee"><b>Arrivée'+(x.etat?' <span class="prov">(provisoire)</span>':'')+'</b> '+top.map(function(n){ return '<span class="ch'+(c.synthese.indexOf(n)>=0||hors.indexOf(n)>=0?' hit':'')+'">'+esc(n)+'</span>'; }).join('')+'</div>';
        // Simulation répartition simple gagnant (20 € sur les 3 premiers de la synthèse), dès les rapports officiels
        if (window.NTREP && x.lc && x.lc.definitive && x.lc.arrivee.length && c.synthese.length >= 3) {
          var ex1 = (x.lc.exaequo || []).filter(function(e){ return e.rang === 1; })[0];
          var rs = NTREP.calculer(c.synthese, x.lc.partants, ex1 ? ex1.chevaux : [x.lc.arrivee[0]], x.lc.rapports);
          var eu = function(v){ return (Math.round(v * 100) / 100).toFixed(2).replace('.', ',') + ' €'; };
          if (rs.etat === 'joue') h += '<div class="repsim"><b>Répartition simple gagnant '+NTREP.MISE+' €</b> sur les 3 premiers : '+rs.chevaux.map(function(ch){ return '<span'+(ch.gagne?' class="pos"':'')+'>'+esc(ch.n)+' ('+eu(ch.mise)+')</span>'; }).join(' · ')+
            '<br>Misé '+eu(rs.mise)+' · rapporté '+eu(rs.retour)+' · net <b class="'+(rs.net >= 0 ? 'pos' : 'neg')+'">'+(rs.net >= 0 ? '+' : '−')+eu(Math.abs(rs.net))+'</b> <a href="/stats.html#repart">Bilan</a></div>';
          else if (rs.etat === 'nonjouable') h += '<div class="repsim"><b>Répartition simple gagnant '+NTREP.MISE+' €</b> : non jouable ('+esc(rs.raison)+') <a href="/stats.html#repart">Bilan</a></div>';
        }
        if (x.raps.length) h += '<table class="rap">'+x.raps.map(function(r, i, T){ return '<tr><td>'+esc(nomRap(T, r))+'</td><td>'+euros(r.euros)+'</td></tr>'; }).join('')+'</table>';
        if (x.parts.length) {
          var trot = /ATTELE|MONTE/.test((x.lc && x.lc.discipline) || '') || /trot/i.test(re.discipline || '');
          var dist = x.lc && x.lc.distance ? ' · ' + x.lc.distance + ' m' : '';
          h += '<details class="parts" open><summary>Partants ('+x.parts.filter(function(p){return !p.np;}).length+')'+dist+'</summary><div class="plist"'+(L && L.reunion && /^\d{4}-\d{2}-\d{2}$/.test(jIso) ? ' data-spurl="/api/stats-partants?jour='+jIso+'&r='+L.reunion+'&c='+ncrs+'"' : '')+'>'+x.parts.map(function(p){
            var inf = [];
            if (p.monte) inf.push('<b>'+lienPro('jockey', p.monte)+'</b>');
            if (trot) { inf.push(p.fer ? '<span class="fer">'+esc(p.fer)+'</span>' : 'Ferré'); if (p.recul) inf.push('<span class="rec">+'+p.recul+' m</span>'); }
            else { if (p.poids) inf.push(String(p.poids).replace('.', ',')+' kg'); if (p.corde) inf.push('corde '+p.corde); }
            if (p.oeil) inf.push(esc(p.oeil));
            if (p.entr) inf.push('entr. '+lienPro('entraineur', p.entr));
            var rangCpc = c.synthese.indexOf(p.n), dansCpc = rangCpc >= 0 && !p.np;
            return '<div class="pt'+(p.np?' np':'')+(c.choix.indexOf(p.n)>=0?' coeur':'')+'" data-n="'+esc(p.n)+'"'+(dansCpc?' style="box-shadow:inset 5px 0 0 hsl(214,48%,'+Math.min(90, 62 + rangCpc * 4)+'%)"':'')+'><div class="l1"><span class="pn">'+esc(p.n)+'</span><span class="pnom">'+(AL[p.n]?'<span title="Alerte N-TURF de Bruno">⚡</span> ':'')+(c.choix.indexOf(p.n)>=0?'<span class="pcoeur">❤</span> ':'')+((c.coeurJoueurs||[]).indexOf(p.n)>=0?'<span class="pcoeur">💛</span> ':'')+(c.notes.indexOf(p.n)>=0?'<span class="pnote">★</span> ':'')+(window.lienCheval ? lienCheval(p.nom) : esc(p.nom))+(dansCpc?' <small class="pq-syn-rang">Synthèse n°'+(rangCpc + 1)+'</small>':'')+(x.repNums.indexOf(p.n)>=0?' <span class="rbs">★</span>':'')+(p.np?' (NP)':'')+(p.age?' <small>'+esc(p.sexe)+p.age+'</small>':'')+'</span>'+(p.cote?'<span class="pc2"><small>cote </small>'+String(p.cote).replace('.', ',')+'</span>':'')+'</div>'+
              '<div class="l2">'+inf.join(' · ')+'</div>'+(p.musique?'<div class="l2 mus">'+esc(p.musique)+'</div>':'')+'<span class="spb" data-n="'+esc(p.n)+'"></span></div>';
          }).join('')+'</div></details>';
        }
        h += '</div>';
      });
      h += '</div>';
    });
    return h;
  }
  // Va chercher les données PMU de chaque réunion puis rappelle fin(live)
  // Si un appel échoue (PMU lent, réseau), on garde ce qui était déjà affiché au lieu de l'effacer
  var DERNIER = {};
  function chargerLive(d, fin){
    if (!d || !d.reunions) return fin({});
    var live = {}, reste = d.reunions.length;
    d.reunions.forEach(function(re, i){
      var cle = d.date + '|' + (re.brut || re.hippodrome);
      fetch('/api/pmu/reunion?date='+encodeURIComponent(d.date)+'&hippo='+encodeURIComponent(re.brut || re.hippodrome)+'&r='+encodeURIComponent(String(re.nom || '').replace(/\D/g, '')))
        .then(function(r){ return r.json(); }).then(function(x){ if (x && x.trouve) DERNIER[cle] = x; live[i] = (x && x.trouve) ? x : (DERNIER[cle] || x); })
        .catch(function(){ if (DERNIER[cle]) live[i] = DERNIER[cle]; }).then(function(){ if (--reste === 0) fin(live); });
    });
  }
  function brancherOnglets(root){
    var lg = root.querySelector('.legcpc'); if (lg) lg.addEventListener('toggle', function(){ LEG = lg.open; });
    root.querySelectorAll('.cbtn a').forEach(function(a){
      a.onclick = function(e){
        e.preventDefault();
        var r = a.getAttribute('data-r'), j = parseInt(a.getAttribute('data-c'), 10);
        SEL[r] = j;
        var reu = a.closest('.reu');
        reu.querySelectorAll('.cbtn a').forEach(function(x){ x.classList.toggle('on', x === a); });
        reu.querySelectorAll('.crs').forEach(function(x){ x.hidden = x.id !== 'c'+r+'-'+j; });
      };
    });
    root.querySelectorAll('nav.inner a').forEach(function(a){
      a.onclick = function(e){
        e.preventDefault();
        root.querySelectorAll('nav.inner a').forEach(function(x){ x.className = x === a ? 'on' : ''; });
        root.querySelectorAll('.reu').forEach(function(x){ x.hidden = x.getAttribute('data-r') !== a.getAttribute('data-r'); });
      };
    });
  }
  // Remplit « 👥 X pronos de membres » au-dessus de chaque synthèse
  // Projet d'étude « 5 dernières perfs » (méthode d'un membre), en petit sous la synthèse de chaque course
  function majPerfs(el){
    var a = el.querySelector('.pmlien[data-j]'); if (!a) return;
    var j = a.getAttribute('data-j').split('-').reverse().join('/');
    fetch('/api/membres/perfs?date=' + encodeURIComponent(j), {credentials:'same-origin'}).then(function(r){ return r.ok ? r.json() : null; }).then(function(d){
      if (!d || !d.reunions) return; var M = {};
      d.reunions.forEach(function(r){ r.courses.forEach(function(c){ M[r.r + '-' + c.c] = c; }); });
      el.querySelectorAll('.pmlien[data-pm]').forEach(function(l){
        var c = M[l.getAttribute('data-pm')], z = l.parentNode.querySelector('.pfsyn[data-pm="' + l.getAttribute('data-pm') + '"]');
        if (!c) { if (z) z.remove(); return; }
        if (!z) { z = document.createElement('div'); z.className = 'pfsyn'; z.setAttribute('data-pm', l.getAttribute('data-pm')); l.parentNode.insertBefore(z, l); }
        var arr = (c.arrivee || []).slice(0, 4);
        z.innerHTML = '📐 <i>Projet d\'études · 5 dernières perfs :</i> ' + c.classement.slice(0, 8).map(function(x){ return arr.indexOf(x.n) >= 0 ? '<b style="color:#c0392b">' + x.n + '</b>' : x.n; }).join(' - ');
      });
    }).catch(function(){});
  }
  // Synthèse des membres sous chaque course : construite automatiquement à partir des paris de La Balançoire,
  // visible seulement par ceux qui ont joué au moins un pari ce jour-là
  function majPm(el){
    var a = el.querySelector('.pmlien[data-j]'); if (!a) return;
    fetch('/api/jeu?synthese=' + a.getAttribute('data-j'), {credentials:'same-origin'}).then(function(r){ return r.ok ? r.json() : null; }).then(function(t){
      if (!t) return;
      el.querySelectorAll('.pmlien[data-pm]').forEach(function(l){
        var S = t.syntheses && t.syntheses[l.getAttribute('data-pm')], z = l.nextElementSibling && l.nextElementSibling.classList.contains('pmsyn') ? l.nextElementSibling : null;
        if (!z) { z = document.createElement('div'); z.className = 'pmsyn'; l.parentNode.insertBefore(z, l.nextSibling); }
        if (t.verrou) { z.innerHTML = '<small>🔒 Synthèse des membres : réservée aux participants du jour. Joue aujourd\'hui le <a href="/concours.html">concours Quinté+</a> ou une course à La Balançoire pour la voir.</small>'; return; }
        if (!S || !S.top.length) { z.innerHTML = '<small>Synthèse des membres : pas encore de joueur sur cette course.</small>'; return; }
        var lg = function(L){ return L.map(function(x, i){ return '<span class="' + (i < 3 ? 'pt3' : '') + '" title="' + x.voix + ' joueur' + (x.voix > 1 ? 's' : '') + '">' + x.n + '</span>'; }).join(''); };
        z.innerHTML = '<b>Synthèse des membres</b> <small>(' + S.joueurs + ' joueur' + (S.joueurs > 1 ? 's' : '') + ')</small> ' + lg(S.top) +
          (S.pond && S.pond.length ? '<br><small style="width:100%"></small><small><i>Pondérée par les résultats :</i></small> ' + lg(S.pond) : '');
      });
    }).catch(function(){});
  }
  // Archive du fichier (feuille « Archive ») : tous les Quinté+ passés, au même format que le jour (tableau de saisie, approches, arrivée, rapports, cotes).
  // Sert à remplir les Archives du site : seuls les jours absents y sont ajoutés, jamais un jour déjà présent.
  function lireArchive(wb){
    var ws = wb.Sheets['Archive']; if (!ws || typeof XLSX === 'undefined') return [];
    var T = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    if (!T.length) return [];
    var H = {}; (T[0] || []).forEach(function(h, i){ if (h !== null && h !== undefined && H[String(h).trim()] === undefined) H[String(h).trim()] = i; });
    var nb = function(r, k){ var i = H[k]; if (i === undefined) return null; var v = r[i]; if (typeof v === 'string') { v = v.trim().replace(',', '.'); if (!/^\d+(\.\d+)?$/.test(v)) return null; v = parseFloat(v); } return typeof v === 'number' && isFinite(v) ? v : null; };
    var serie = function(r, base, n){ var out = []; for (var k = 1; k <= n; k++){ var v = nb(r, base + k); if (v !== null && v > 0 && out.indexOf(v) < 0) out.push(v); } return out; };
    var out = [], sansDate = 0;
    for (var i = 1; i < T.length; i++){
      var r = T[i] || [], dv = r[H['Date']];
      if (!dv) { if (r.some(function(v){ return v !== null && v !== ''; })) sansDate++; continue; }
      var d = dv instanceof Date ? new Date(dv.getTime() + 12 * 3600000) : null;
      if (!d || isNaN(d)) { sansDate++; continue; }
      var date = ('0' + d.getUTCDate()).slice(-2) + '/' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '/' + d.getUTCFullYear();
      var q = { date: date, discipline: r[H['Discipline']] || '', partants: nb(r, 'Nb_Partants'), source: 'archive',
        lignes: { A: serie(r, 'LA', 8), B: [], C: serie(r, 'LC', 8), D: [] }, pondere: serie(r, 'Pondere', 8), synthese: serie(r, 'Synthese', 8), perso: serie(r, 'Perso', 8),
        arrivee: serie(r, 'Arrivee', 5), rapports: {}, approches: {}, cotes: [] };
      // les lignes B et D peuvent répéter un même cheval : on les garde telles quelles
      ['A','B','C','D'].forEach(function(L){ var a = []; for (var k = 1; k <= 8; k++){ var v = nb(r, 'L' + L + k); if (v !== null && v > 0) a.push(v); } q.lignes[L] = a; });
      [['Simple gagnant','Rap_SG'],['Simple placé 1er','Rap_SP'],['Simple placé 2e','Rap_SP2'],['Simple placé 3e','Rap_SP3'],
       ['Couplé gagnant','Rap_CG'],['Couplé placé 1-2','Rap_CG2'],['Couplé placé 1-3','Rap_CG3'],['Couplé placé 2-3','Rap_CG4'],
       ['Tiercé ordre','Rap_CP1'],['Tiercé désordre','Rap_CP2'],['Quarté ordre','Rap_CP3'],['Quarté désordre','Rap_CP4'],['Quarté bonus 3','Bonus3_Quarte'],
       ['Quinté ordre','Rap_CP5'],['Quinté désordre','Rap_CP6'],['Quinté bonus 4','Bonus4_Quinte'],['Quinté bonus 3','Bonus3_Quinte'],
       ['2 sur 4','Rap_CP7'],['Multi','Rap_CP8']].forEach(function(x){ var v = nb(r, x[1]); if (v !== null && v > 0) q.rapports[x[0]] = v; });
      var tcr = serie(r, 'TCR_', 12), algo = serie(r, 'Algo_', 16);
      if (tcr.length) q.approches.TCR = { selection: tcr };
      if (algo.length) q.approches.ALGO = { selection: algo };
      for (var k = 1; k <= 30; k++){ var c = nb(r, 'Cote_Matin_' + k); if (c !== null && c > 0) q.cotes.push({ n: k, cote: c }); }
      if (q.synthese.length >= 3 || q.lignes.A.length) out.push(q); else sansDate++;
    }
    out.sansDate = sansDate;
    return out;
  }
  return { lire: lire, lireArchive: lireArchive, afficher: afficher, chargerQuinte: chargerQuinte, lireCpc: lireCpc, afficherCpc: afficherCpc, brancherOnglets: brancherOnglets, chargerLive: chargerLive, majPm: majPm, majPerfs: majPerfs };
})();

// 13/12/2026 : à côté de notre synthèse, celle du course par course, même course Quinté+, pour comparer
var CPCQ = {};
function cpcQuinte(dfr, arr, nbCols){
  nbCols = nbCols || 8;
  var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dfr || ''); if (!m) return '';
  var iso = m[3] + '-' + m[2] + '-' + m[1];
  function rendre(d){
    if (!d || !d.synthese || !d.synthese.length) return '<div id="cpcQ"></div>';
    var vides = ''; for (var i = d.synthese.length; i < nbCols; i++) vides += '<span class="pq-vide" aria-hidden="true"></span>';
    return '<div id="cpcQ" style="border:1.5px solid #AFC3E2;border-radius:10px;padding:6px 0;margin:7px 0;background:#F7F9FD"><b style="color:#174A8B;padding:0 10px">Synthèse du course par course — même course</b><div class="sel pq-aligne pq-cpc-aligne" style="margin-top:4px;--pq-cols:'+nbCols+'"><span class="pq-vide" aria-hidden="true"></span>' +
      d.synthese.map(function(n, k){ var clairQ = Math.min(90, 62 + k * 4); return '<span class="ch' + ((arr || []).indexOf(n) >= 0 ? ' hit' : '') + '" style="position:relative;' + ((arr || []).indexOf(n) >= 0 ? 'background:#fff;color:#174A8B;border:2px solid #174A8B' : 'background:linear-gradient(180deg,hsl(214,48%,' + Math.min(96, clairQ + 5) + '%),hsl(214,48%,' + clairQ + '%));color:#174A8B;border-color:#AFC3E2') + '">' + n + petitPlaceQ(k + 1) + '</span>'; }).join('') + vides + '</div></div>';
  }
  if (CPCQ[iso] !== undefined) return rendre(CPCQ[iso]);
  CPCQ[iso] = null;
  fetch('/api/membres/cpc-quinte?jour=' + iso, {credentials:'same-origin'}).then(function(r){ return r.ok ? r.json() : null; }).then(function(d){
    CPCQ[iso] = d; var z = document.getElementById('cpcQ'); if (z && d && d.synthese && d.synthese.length) z.outerHTML = rendre(d);
  }).catch(function(){});
  return '<div id="cpcQ"></div>';
}
