// Outils intégrés à une course de La Balançoire (04/12/2026) : le joueur ne quitte pas la course qu'il joue.
// - Répartition simple gagnant : combien jouer sur chaque cheval (en neurones) pour encaisser la même somme ou viser un bénéfice
// - Réducteur de chevaux : tickets de 5 qui couvrent une liste de 8 à 11 chevaux (même calcul que la page Outils)
// Les cotes viennent des partants de la course (cote PMU du moment). L'état est gardé quand la page de la course se redessine.
(function(){
  var S = {}; // état par course
  function E(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function nr(v){ return (Math.round(v * 100) / 100).toFixed(2).replace('.', ','); }
  function nums(t){ var out = []; String(t || '').split(/[^0-9]+/).forEach(function(x){ var n = parseInt(x, 10); if (n > 0 && n < 31 && out.indexOf(n) < 0) out.push(n); }); return out; }
  function combis(arr, k){ var out = []; (function rec(s, acc){ if (acc.length === k) { out.push(acc.slice()); return; } for (var i = s; i < arr.length; i++){ acc.push(arr[i]); rec(i + 1, acc); acc.pop(); } })(0, []); return out; }
  // même méthode de couverture que l'outil « Réducteur de chevaux » de la page Outils
  function couvrir(autres, k, mode){
    var cand = combis(autres, k), cibles, ok;
    if (mode === 'multi') { var t = Math.max(0, k - 1); cibles = combis(autres, t); ok = function(tk, cb){ return cb.every(function(x){ return tk.indexOf(x) >= 0; }); }; }
    else { cibles = combis(autres, k); ok = function(tk, cb){ var c = 0; cb.forEach(function(x){ if (tk.indexOf(x) >= 0) c++; }); return c >= k - 1; }; }
    if (!cibles.length || cibles[0].length === 0) return [cand[0]];
    var M = cand.map(function(tk){ var s = []; cibles.forEach(function(cb, j){ if (ok(tk, cb)) s.push(j); }); return s; });
    var best = null, fin = Date.now() + 250;
    for (var essai = 0; essai < 400 && (essai < 5 || Date.now() < fin); essai++){
      var reste = {}, n = cibles.length, choix = [];
      cibles.forEach(function(_, j){ reste[j] = 1; });
      while (n > 0){
        var bv = -1, bi = [];
        M.forEach(function(s, i){ var v = 0; s.forEach(function(j){ if (reste[j]) v++; }); if (v > bv) { bv = v; bi = [i]; } else if (v === bv) bi.push(i); });
        var pick = bi[essai === 0 ? 0 : Math.floor(Math.random() * bi.length)];
        choix.push(pick); M[pick].forEach(function(j){ if (reste[j]) { reste[j] = 0; n--; } });
        if (best && choix.length >= best.length) break;
      }
      if (n === 0 && (!best || choix.length < best.length)) best = choix.slice();
    }
    return best.map(function(i){ return cand[i]; });
  }

  // 30/12/2026 (Bruno) : le réducteur ne doit pas imposer le Multi. Le joueur choisit le type
  // de jeu de ses tickets de 5, parmi les jeux que la course propose réellement (liste passée
  // par la page). Vrais tarifs de La Balançoire, Flexi le plus bas quand il s'applique :
  // Quinté+ ligne de 5 chevaux, 1 combinaison à 2 ; Quarté+ 5 chevaux combinés, 5 combinaisons
  // à 1,50 en Flexi 50 % ; Tiercé 5 chevaux combinés, 10 combinaisons à 1 en Flexi 50 % ;
  // Multi en 4 combiné 5 chevaux, 5 combinaisons à 3 en Flexi 25 %.
  var JEUX_RD = {
    QN: { nom: 'Quinté+', prix: 2, detail: 'Quinté+ en ligne (5 chevaux)', bas: 'déjà au prix le plus bas pour ce jeu' },
    // 30/12/2026 (Bruno) : le Pick 5 équivaut à un Quinté, le réducteur le propose
    // uniquement sur la course du Pick 5 et sur celle du Quinté+ (liste passée par la page).
    // Tarif du site : 2 neurones la ligne de 5 chevaux, comme le Quinté+.
    // version pick5b : republication pour que le bouton arrive bien chez le joueur
    P5: { nom: 'Pick 5', prix: 2, detail: 'Pick 5 en ligne (5 chevaux)', bas: 'déjà au prix le plus bas pour ce jeu' },
    QU: { nom: 'Quarté+', prix: 3.75, detail: 'Quarté+ combiné (5 chevaux, Flexi 50 %)', bas: 'déjà en Flexi 50 %, le prix le plus bas pour ce jeu' },
    TI: { nom: 'Tiercé', prix: 5, detail: 'Tiercé combiné (5 chevaux, Flexi 50 %)', bas: 'déjà en Flexi 50 %, le prix le plus bas pour ce jeu' },
    MU: { nom: 'Multi', prix: 3.75, detail: 'Multi en 4 combiné (5 chevaux, Flexi 25 %)', bas: 'déjà en Flexi 25 %, le prix le plus bas pour ce jeu' }
  };
  var ORDRE_RD = ['QN', 'P5', 'QU', 'TI', 'MU'];

  function etat(cle){ return S[cle] || (S[cle] = { ouvert: '', rep: { lignes: [], mode: 'mise', val: '', msg: '', msgErr: false, confirme: false, sig: '', paris: [] }, rd: { txt: '', bases: [], mode: 'multi', jeu: 'MU', syn: [], amorce: false, msg: '', msgErr: false, confirme: false, sig: '', syncPret: false } }); }
  // 31/12/2026 (Bruno) : la liste du réducteur et les cases des partants
  // se suivent dans les deux sens. Même ensemble de chevaux, quel que
  // soit l'ordre d'écriture, donc pas de boucle entre les deux affichages.
  function memeListe(a, b){
    var x = (a || []).slice().sort(function(p, q){ return p - q; }).join(' ');
    var y = (b || []).slice().sort(function(p, q){ return p - q; }).join(' ');
    return x === y;
  }

  // ---------- Répartition ----------
  // 30/12/2026 (Bruno) : en jeu simple, la mise minimum est 1, comme au PMU,
  // et elle se joue en euros entiers (neurones entiers à La Balançoire).
  // Le calculateur ne propose donc plus de 0,75 ou de 1,25 : chaque cheval
  // reçoit au moins 1, en nombre entier, et le total demandé est respecté.
  // Exemple : 10 sur trois chevaux peut donner 8, 1 et 1, total 10.
  function repartEntiere(ch, total){
    var inv = ch.reduce(function(a, x){ return a + 1 / x.c; }, 0), somme = 0;
    ch.forEach(function(x){ x.ideal = total * (1 / x.c) / inv; x.m = Math.max(1, Math.floor(x.ideal)); somme += x.m; });
    while (somme < total) {
      var plus = ch[0];
      ch.forEach(function(x){ if (x.ideal - x.m > plus.ideal - plus.m) plus = x; });
      plus.m++; somme++;
    }
    while (somme > total) {
      var moins = null;
      ch.forEach(function(x){ if (x.m > 1 && (!moins || x.m - x.ideal > moins.m - moins.ideal)) moins = x; });
      if (!moins) break;
      moins.m--; somme--;
    }
    return somme;
  }
  function repCalc(z, s, cotes, noms){
    var res = z.querySelector('.oc-rres'), ch = [];
    s.rep.lignes.forEach(function(n){ var c = cotes[n]; if (n && c > 1) ch.push({ n: n, nom: (noms && noms[n]) || '', c: c }); });
    var v = parseFloat(String(s.rep.val).replace(',', '.'));
    if (ch.length < 2 || !(v > 0)) { res.innerHTML = '<p class="note2">Choisis au moins 2 chevaux qui ont une cote, puis le nombre de neurones. En simple gagnant, la mise minimum est de 1 neurone par cheval, en nombre entier.</p>'; return; }
    var inv = ch.reduce(function(a, x){ return a + 1 / x.c; }, 0), total;
    if (s.rep.mode === 'mise') {
      total = Math.round(v);
      if (total < ch.length) { res.innerHTML = '<p class="msg err">Impossible avec ' + nr(v) + ' neurones sur ' + ch.length + ' chevaux : en simple gagnant, il faut au moins 1 neurone par cheval, donc au moins ' + ch.length + ' neurones en tout. Augmente le montant ou retire un cheval.</p>'; return; }
    } else {
      if (inv >= 1) { res.innerHTML = '<p class="msg err">Impossible avec ces cotes : on ne peut pas viser un bénéfice sur tous ces chevaux. Retire un cheval.</p>'; return; }
      total = Math.max(ch.length, Math.round(v / (1 - inv) * inv));
    }
    var tot = repartEntiere(ch, total);
    var sig = s.rep.mode + '|' + s.rep.val + '|' + ch.map(function(x){ return x.n + ':' + x.m; }).join('/');
    if (s.rep.sig !== sig) { s.rep.sig = sig; s.rep.confirme = false; s.rep.msg = ''; s.rep.msgErr = false; }
    s.rep.paris = ch.map(function(x){ return { n: x.n, nom: x.nom, mise: x.m }; });
    var h = '<table class="st"><tr><th>Cheval</th><th>Cote</th><th>À jouer</th><th>Si il gagne</th></tr>';
    ch.forEach(function(x){ var enc = x.m * x.c; h += '<tr><td><b>' + x.n + (x.nom ? ' ' + E(x.nom) : '') + '</b></td><td>' + nr(x.c) + '</td><td><b>' + x.m + '</b></td><td class="' + (enc - tot >= 0 ? 'pos' : 'neg') + '">' + (enc - tot >= 0 ? '+' : '−') + nr(Math.abs(enc - tot)) + '</td></tr>'; });
    h += '</table><p class="note2" style="font-size:1.2em">Total : <b>' + tot + ' neurones</b>' + (s.rep.mode === 'mise' && tot !== v ? ' (arrondi à l\'entier le plus proche des ' + nr(v) + ' demandés)' : '') + '. Si aucun ne gagne : −' + tot + '. Mises en neurones entiers, 1 minimum par cheval, comme en simple gagnant au PMU. Les cotes bougent jusqu\'au départ.</p>';
    // 30/12/2026 (Bruno) : jouer la répartition directement depuis le course
    // par course, comme les tickets du réducteur, en un seul coup.
    if (s.jouerRep) {
      var trop = s.dispo != null && tot > s.dispo + 0.001;
      if (trop) s.rep.confirme = false;
      if (s.rep.msg) h += '<p class="note2" style="font-size:1.05em">' + s.rep.msg + '</p>';
      if (trop) h += '<p class="note2" style="font-size:1.05em;color:#8a5a00">⚠ <b>Répartition = ' + tot + ' neurones</b>, et tu n\'as que <b>' + nr(s.dispo) + ' neurones disponibles</b> sur cette course. Réduis le montant ou retire un cheval : dès que le total rentre, ce message disparaît et tu peux jouer.</p>';
      if (!s.rep.confirme) { if (!s.rep.msg || s.rep.msgErr) h += '<p style="margin:10px 0"><button type="button" class="btn" data-rpj="1"' + (trop ? ' disabled' : '') + ' style="font-size:1.1em;padding:10px 16px' + (trop ? ';opacity:.45;cursor:not-allowed' : '') + '">🎯 Jouer cette répartition en simple gagnant — ' + tot + ' neurones</button></p>'; }
      else h += '<div style="background:#fff3cc;border:2px solid #c98a00;border-radius:10px;padding:10px 12px;margin:10px 0"><b style="font-size:1.2em">⚠️ Confirme avant de jouer</b><br>' +
        ch.length + ' paris simple gagnant en un seul coup, dans La Balançoire (aucun argent réel) :<br>' +
        ch.map(function(x){ return '<b>' + x.n + (x.nom ? ' ' + E(x.nom) : '') + '</b> : ' + x.m + ' neurone' + (x.m > 1 ? 's' : ''); }).join('<br>') +
        '<br>Total : <b style="font-size:1.2em">' + tot + ' neurones</b>' +
        '<p style="margin:10px 0 0"><button type="button" class="btn" data-rpjoui="1" style="font-size:1.1em;padding:10px 16px">✅ Oui, je joue cette répartition (' + tot + ' neurones)</button> ' +
        '<button type="button" class="btn ghost" data-rpjnon="1" style="padding:10px 16px">Non, annuler</button></p></div>';
    }
    res.innerHTML = h;
    var bj = res.querySelector('[data-rpj]'); if (bj) bj.onclick = function(){ s.rep.confirme = true; repCalc(z, s, cotes, noms); };
    var bn = res.querySelector('[data-rpjnon]'); if (bn) bn.onclick = function(){ s.rep.confirme = false; repCalc(z, s, cotes, noms); };
    var bo = res.querySelector('[data-rpjoui]'); if (bo) bo.onclick = function(){
      bo.disabled = true; bo.textContent = '⏳ Enregistrement…';
      s.jouerRep(s.rep.paris || []).then(function(){
        s.rep.confirme = false; s.rep.msgErr = false;
        s.rep.msg = '<span class="pos"><b>✅ Répartition jouée en simple gagnant.</b> Tes paris sont dans tes sélections sur cette course. Bonne chance !</span>';
        repCalc(z, s, cotes, noms);
      }).catch(function(e){
        s.rep.confirme = false; s.rep.msgErr = true;
        s.rep.msg = '<span style="color:#8a5a00"><b>⚠ Pas joué : ' + E(e && e.message || 'erreur') + '</b> Tu peux réduire le montant ci-dessus, puis réessayer avec le bouton ci-dessous.</span>';
        repCalc(z, s, cotes, noms);
      });
    };
  }
  function repRendu(z, s, P){
    var cotes = {}, noms = {}; P.forEach(function(p){ noms[p.n] = p.nom || ''; if (!p.np && p.cote) cotes[p.n] = +p.cote; });
    var h = '<p class="note2">Touche les chevaux à jouer : leur cote PMU récente est reprise toute seule (elle bouge jusqu\'au départ, recharge la course pour l\'actualiser). En simple gagnant, la mise minimum est de 1 neurone par cheval, en nombre entier.</p><div class="oc-ch">' +
      P.filter(function(p){ return !p.np; }).map(function(p){ var on = s.rep.lignes.indexOf(p.n) >= 0; return '<button type="button" data-rn="' + p.n + '" class="' + (on ? 'on' : '') + '">' + p.n + '<small>' + (cotes[p.n] ? nr(cotes[p.n]) : '–') + '</small></button>'; }).join('') + '</div>' +
      '<div class="oc-mode"><label><input type="radio" name="ocm" value="mise"' + (s.rep.mode === 'mise' ? ' checked' : '') + '> Je joue en tout</label><label><input type="radio" name="ocm" value="gain"' + (s.rep.mode === 'gain' ? ' checked' : '') + '> Je veux gagner</label>' +
      ' <input class="oc-val" inputmode="decimal" placeholder="neurones" value="' + E(s.rep.val) + '" style="width:90px"></div><div class="oc-rres"></div>';
    z.querySelector('.oc-p').innerHTML = h;
    function touche(){ s.rep.msg = ''; s.rep.msgErr = false; s.rep.confirme = false; }
    z.querySelectorAll('[data-rn]').forEach(function(b){ b.onclick = function(){ var n = +b.getAttribute('data-rn'), k = s.rep.lignes.indexOf(n); if (k >= 0) s.rep.lignes.splice(k, 1); else s.rep.lignes.push(n); b.classList.toggle('on', k < 0); touche(); repCalc(z, s, cotes, noms); }; });
    z.querySelectorAll('[name=ocm]').forEach(function(r){ r.onchange = function(){ s.rep.mode = r.value; touche(); repCalc(z, s, cotes, noms); }; });
    z.querySelector('.oc-val').oninput = function(){ s.rep.val = this.value; touche(); repCalc(z, s, cotes, noms); };
    repCalc(z, s, cotes, noms);
  }

  // ---------- Réducteur ----------
  function rdRendu(z, s, P){
    var ch = nums(s.rd.txt).filter(function(n){ return P.some(function(p){ return p.n === n && !p.np; }); }).slice(0, 11);
    s.rd.bases = s.rd.bases.filter(function(n){ return ch.indexOf(n) >= 0; });
    var ok = ch.length >= 8 && ch.length <= 11;
    // 18/12/2026 : le clavier chiffres du téléphone n'a pas d'espace → on touche les numéros, ou on tape avec le clavier normal
    // 26/12/2026 (Bruno) : la synthèse N-TURF est déjà cochée et affichée en gros, ajout/retrait libre ensuite
    var syn = (s.rd.syn || []).filter(function(n){ return P.some(function(p){ return p.n === n && !p.np; }); });
    var h = (syn.length ? '<div style="background:#e7f6ec;border:2px solid #1d7a3a;border-radius:10px;padding:8px 10px;margin:6px 0"><b style="font-size:1.25em">🎯 Synthèse N-TURF déjà cochée : ' + syn.join(' · ') + '</b><br><span class="note2">Ajoute ou retire les chevaux que tu veux' + (ch.length < 8 ? ' — encore ' + (8 - ch.length) + ' à ajouter pour arriver à 8' : '') + '.</span></div>' : '') +
      '<div style="font-size:1.45em;margin:8px 0"><b>' + ch.length + ' cheval' + (ch.length > 1 ? 'aux' : '') + ' gardé' + (ch.length > 1 ? 's' : '') + '</b>' + (ch.length ? ' : ' + ch.join(' · ') : '') + '</div>' +
      '<p class="note2">Touche de 8 à 11 chevaux (ou tape-les : 4 7 1 12… avec espaces, virgules ou tirets), puis touche 0 à 3 bases si tu veux. ★ = synthèse N-TURF. Les mêmes chevaux sont cochés dans les partants, et cocher ou décocher un partant met cette liste à jour.</p>' +
      '<div class="oc-ch oc-pick">' + P.filter(function(p){ return !p.np; }).map(function(p){ return '<button type="button" data-rp="' + p.n + '" class="' + (ch.indexOf(p.n) >= 0 ? 'on' : '') + '">' + p.n + (syn.indexOf(p.n) >= 0 ? '★' : '') + '</button>'; }).join('') + '</div>' +
      '<input class="oc-rdl" inputmode="text" autocomplete="off" value="' + E(s.rd.txt) + '" placeholder="n° des chevaux" style="width:100%;box-sizing:border-box">' +
      '<p class="note2" style="margin:6px 0 2px"><b>Bases</b> (touche un cheval de ta liste) :</p>' +
      '<div class="oc-ch">' + ch.map(function(n){ return '<button type="button" data-rb="' + n + '" class="' + (s.rd.bases.indexOf(n) >= 0 ? 'on' : '') + '">' + n + '</button>'; }).join('') + '</div>' +
      '<p class="note2">' + (ch.length ? (ok ? '' : 'Il en faut de 8 à 11 · ') + (s.rd.bases.length ? 'base' + (s.rd.bases.length > 1 ? 's' : '') + ' : ' + s.rd.bases.join(', ') : 'sans base') : '') + '</p>';
    // Choix du type de jeu des tickets (30/12/2026, Bruno) : seulement les jeux proposés
    // sur cette course, Quinté+ compris sur la course du Quinté+. Changer de jeu ne perd
    // ni la liste de chevaux ni les bases, le total se recalcule aussitôt.
    if (s.jouer && s.jeux && s.jeux.length) {
      h += '<p class="note2" style="margin:8px 0 2px"><b>Jouer ces tickets en :</b></p><div class="oc-jeux">' +
        s.jeux.map(function(k){ return '<button type="button" data-rjeu="' + k + '" class="' + (s.rd.jeu === k ? 'on' : '') + '" aria-pressed="' + (s.rd.jeu === k ? 'true' : 'false') + '">' + JEUX_RD[k].nom + '</button>'; }).join('') + '</div>';
    }
    if (ok) {
      h += '<div class="oc-mode"><label><input type="radio" name="ocr" value="multi"' + (s.rd.mode === 'multi' ? ' checked' : '') + '> Les 4 premiers ensemble</label><label><input type="radio" name="ocr" value="q45"' + (s.rd.mode === 'q45' ? ' checked' : '') + '> 4 des 5 premiers</label></div>';
      var autres = ch.filter(function(n){ return s.rd.bases.indexOf(n) < 0; }), k = 5 - s.rd.bases.length, T = autres.length >= k ? couvrir(autres, k, s.rd.mode).map(function(t){ return s.rd.bases.concat(t.slice().sort(function(a, b){ return a - b; })); }) : null;
      if (T) {
        h += '<p class="note2"><b>' + T.length + ' tickets de 5</b> : ' + (s.rd.mode === 'multi' ? 'si les 4 premiers sont tous dans ta liste, ils sont ensemble sur au moins un ticket.' : 'si les 5 premiers sont dans ta liste, au moins un ticket en contient 4.') + '</p><table class="st oc-tk">' +
          T.map(function(l, i){ return '<tr><td>' + (i + 1) + '</td>' + l.map(function(n){ return '<td' + (s.rd.bases.indexOf(n) >= 0 ? ' class="b"' : '') + '>' + n + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
        // 26/12/2026 (Bruno) : jouer tous les tickets en un seul coup, en neurones, confirmation claire avant
        if (s.jouer) {
          var jeuRd = JEUX_RD[s.rd.jeu] || JEUX_RD.MU;
          var sig = s.rd.mode + '|' + s.rd.jeu + '|' + T.map(function(l){ return l.join('-'); }).join('/');
          if (s.rd.sig !== sig) { s.rd.sig = sig; s.rd.confirme = false; s.rd.msg = ''; s.rd.msgErr = false; }
          var prixT = jeuRd.prix, total = Math.round(T.length * prixT * 100) / 100; // prix d'un ticket de 5 dans le jeu choisi, voir JEUX_RD
          // 30/12/2026 (Bruno) : après un dépassement de budget, l'écran restait figé, le message
          // remplaçait le bouton et le réducteur est déjà au prix le plus bas. Maintenant :
          // le total est confronté en direct au disponible, le bouton reste toujours là, et dès
          // que la sélection rentre, l'avertissement disparaît et on peut jouer aussitôt.
          var trop = s.dispo != null && total > s.dispo + 0.001;
          if (trop) s.rd.confirme = false;
          if (s.rd.msg) h += '<p class="note2" style="font-size:1.05em">' + s.rd.msg + '</p>';
          if (trop) h += '<p class="note2" style="font-size:1.05em;color:#8a5a00">⚠ <b>' + T.length + ' tickets ' + jeuRd.nom + ' = ' + nr(total) + ' neurones</b>, et tu n\'as que <b>' + nr(s.dispo) + ' neurones disponibles</b> sur cette course. Ces tickets sont ' + jeuRd.bas + ' : pour rentrer dans ton disponible, retire un cheval, ajoute une base, change de mode ou choisis un autre type de jeu, afin de réduire le total. Dès que le total rentre, ce message disparaît et tu peux jouer.</p>';
          if (!s.rd.confirme) { if (!s.rd.msg || s.rd.msgErr) h += '<p style="margin:10px 0"><button type="button" class="btn" data-rj="1"' + (trop ? ' disabled' : '') + ' style="font-size:1.1em;padding:10px 16px' + (trop ? ';opacity:.45;cursor:not-allowed' : '') + '">🎯 Jouer ces ' + T.length + ' tickets ' + jeuRd.nom + ' en un coup — ' + nr(total) + ' neurones</button></p>'; }
          else h += '<div style="background:#fff3cc;border:2px solid #c98a00;border-radius:10px;padding:10px 12px;margin:10px 0"><b style="font-size:1.2em">⚠️ Confirme avant de jouer</b><br>' +
            T.length + ' tickets ' + jeuRd.detail + ' à ' + nr(prixT) + ' neurones = <b style="font-size:1.2em">' + nr(total) + ' neurones</b> en un seul coup, dans La Balançoire (aucun argent réel).<br>' +
            T.map(function(l, i){ return 'Ticket ' + (i + 1) + ' : <b>' + l.join(' · ') + '</b>'; }).join('<br>') +
            '<p style="margin:10px 0 0"><button type="button" class="btn" data-rjoui="1" style="font-size:1.1em;padding:10px 16px">✅ Oui, je joue les ' + T.length + ' tickets (' + nr(total) + ' neurones)</button> ' +
            '<button type="button" class="btn ghost" data-rjnon="1" style="padding:10px 16px">Non, annuler</button></p></div>';
          s.rd.tickets = T;
        }
      }
    }
    z.querySelector('.oc-p').innerHTML = h;
    var inp = z.querySelector('.oc-rdl');
    // 30/12/2026 (Bruno) : toucher à la sélection efface toujours l'ancien message,
    // même si les tickets calculés ne changent pas, pour pouvoir réessayer aussitôt.
    function touche(){ s.rd.msg = ''; s.rd.msgErr = false; s.rd.confirme = false; }
    // Liste touchée ici : les partants se cochent ou se décochent aussitôt.
    // La page redessine alors la course et remonte l'outil à jour ; si rien
    // n'a changé côté partants, on redessine seulement le réducteur.
    function syncPartants(){
      var L = nums(s.rd.txt).filter(function(n){ return P.some(function(p){ return p.n === n && !p.np; }); }).slice(0, 11);
      s.rd.txt = L.join(' ');
      if (!(s.syncRd && s.syncRd(L))) rdRendu(z, s, P);
    }
    inp.onchange = function(){ s.rd.txt = this.value; touche(); syncPartants(); };
    z.querySelectorAll('[data-rp]').forEach(function(b){ b.onclick = function(){ var n = +b.getAttribute('data-rp'), L = nums(s.rd.txt), k = L.indexOf(n); if (k >= 0) L.splice(k, 1); else if (L.length < 11) L.push(n); s.rd.txt = L.join(' '); touche(); syncPartants(); }; });
    z.querySelectorAll('[data-rb]').forEach(function(b){ b.onclick = function(){ var n = +b.getAttribute('data-rb'), k = s.rd.bases.indexOf(n); if (k >= 0) s.rd.bases.splice(k, 1); else if (s.rd.bases.length < 3) s.rd.bases.push(n); touche(); rdRendu(z, s, P); }; });
    z.querySelectorAll('[name=ocr]').forEach(function(r){ r.onchange = function(){ s.rd.mode = r.value; touche(); rdRendu(z, s, P); }; });
    z.querySelectorAll('[data-rjeu]').forEach(function(b){ b.onclick = function(){ s.rd.jeu = b.getAttribute('data-rjeu'); touche(); rdRendu(z, s, P); }; });
    var bj = z.querySelector('[data-rj]'); if (bj) bj.onclick = function(){ s.rd.confirme = true; rdRendu(z, s, P); };
    var bn = z.querySelector('[data-rjnon]'); if (bn) bn.onclick = function(){ s.rd.confirme = false; rdRendu(z, s, P); };
    var bo = z.querySelector('[data-rjoui]'); if (bo) bo.onclick = function(){
      bo.disabled = true; bo.textContent = '⏳ Enregistrement…';
      s.jouer(s.rd.tickets || [], s.rd.jeu).then(function(){
        s.rd.confirme = false; s.rd.msgErr = false;
        s.rd.msg = '<span class="pos"><b>✅ ' + (s.rd.tickets || []).length + ' tickets ' + (JEUX_RD[s.rd.jeu] || JEUX_RD.MU).nom + ' joués en un coup.</b> Ils sont dans tes sélections sur cette course. Bonne chance !</span>';
        rdRendu(z, s, P);
      }).catch(function(e){
        // 30/12/2026 (Bruno) : message en toutes lettres, ton doux, et le bouton
        // « Jouer » reste affiché dessous pour réessayer après avoir réduit.
        s.rd.confirme = false; s.rd.msgErr = true;
        s.rd.msg = '<span style="color:#8a5a00"><b>⚠ Pas joué : ' + E(e && e.message || 'erreur') + '</b> Tu peux réduire ta sélection ci-dessus, puis réessayer avec le bouton ci-dessous.</span>';
        rdRendu(z, s, P);
      });
    };
  }

  // z : élément où monter les outils ; cle : la course ; P : partants [{n, nom, cote, np}] ;
  // choisis : chevaux déjà choisis par le joueur ; synthese : synthèse N-TURF (déjà cochée au réducteur) ;
  // jouer : fonction(tickets, jeu) → Promise, joue tous les tickets en un coup en neurones
  // dans le type de jeu choisi (France seulement)
  // dispo : neurones disponibles sur cette course (capital + prêt Picsou prévu), pour avertir
  // en direct quand les tickets du réducteur dépassent le disponible (30/12/2026, Bruno)
  // jeux : types de jeu proposés sur cette course parmi QN, P5, QU, TI, MU (30/12/2026, Bruno) ;
  // P5 seulement sur la course du Pick 5 et sur celle du Quinté+ ;
  // sans liste, Multi seul comme avant ; liste vide = aucun jeu du réducteur sur la course
  // jouerRep : fonction(paris) → Promise, joue la répartition simple gagnant
  // directement depuis le course par course (30/12/2026, Bruno), paris =
  // [{n, nom, mise}] en neurones entiers, 1 minimum par cheval
  // syncRd : fonction(liste) → vrai si la page a redessiné la course avec
  // ces chevaux cochés dans les partants (31/12/2026, Bruno). choisis à
  // null veut dire : la page vient de changer de type de jeu ou de
  // formule, la liste du réducteur est gardée et recochée telle quelle.
  window.NTOC = { monter: function(z, cle, P, choisis, synthese, jouer, dispo, jeux, jouerRep, syncRd){
    if (!z) return;
    var s = etat(cle);
    s.jeux = ORDRE_RD.filter(function(k){ return (jeux || ['MU']).indexOf(k) >= 0; });
    if (s.jeux.indexOf(s.rd.jeu) < 0) s.rd.jeu = s.jeux.indexOf('MU') >= 0 ? 'MU' : s.jeux[0];
    s.jouer = s.jeux.length ? (jouer || null) : null;
    s.jouerRep = jouerRep || null;
    s.syncRd = syncRd || null;
    s.dispo = typeof dispo === 'number' && isFinite(dispo) ? dispo : null;
    if (!s.rep.lignes.length && choisis && choisis.length) s.rep.lignes = choisis.slice(0, 6);
    if (synthese && synthese.length) s.rd.syn = synthese.slice(0, 11);
    if (!s.rd.amorce && s.rd.syn.length) { s.rd.txt = s.rd.syn.join(' '); s.rd.amorce = true; }
    else if (!s.rd.txt && choisis && choisis.length >= 8) s.rd.txt = choisis.join(' ');
    if (s.ouvert !== 'rd' && s.rd.syncPret && choisis != null) {
      // Réducteur déjà ouvert puis refermé : cocher ou décocher un partant
      // continue de mettre sa liste à jour, pour la retrouver juste.
      var choisisF = [];
      choisis.forEach(function(n){ if (choisisF.indexOf(n) < 0 && P.some(function(p){ return p.n === n && !p.np; })) choisisF.push(n); });
      var listeF = nums(s.rd.txt).filter(function(n){ return P.some(function(p){ return p.n === n && !p.np; }); }).slice(0, 11);
      if (!memeListe(listeF, choisisF)) {
        s.rd.txt = choisisF.slice(0, 11).join(' ');
        s.rd.bases = s.rd.bases.filter(function(n){ return choisisF.indexOf(n) >= 0; });
        s.rd.msg = ''; s.rd.msgErr = false; s.rd.confirme = false;
      }
    }
    if (s.ouvert === 'rd' && s.syncRd) {
      var listeRd = nums(s.rd.txt).filter(function(n){ return P.some(function(p){ return p.n === n && !p.np; }); }).slice(0, 11);
      if (choisis == null) {
        // Changement de type de jeu ou de formule : la liste gardée reste,
        // les partants se recochent dessus.
        s.rd.syncPret = true;
        if (s.syncRd(listeRd)) return;
      } else {
        var choisisU = [];
        choisis.forEach(function(n){ if (choisisU.indexOf(n) < 0 && P.some(function(p){ return p.n === n && !p.np; })) choisisU.push(n); });
        if (!s.rd.syncPret) {
          // Ouverture du réducteur : sa liste, synthèse comprise, se coche
          // dans les partants.
          s.rd.syncPret = true;
          if (!memeListe(listeRd, choisisU) && s.syncRd(listeRd)) return;
        } else if (!memeListe(listeRd, choisisU)) {
          // Un partant vient d'être coché ou décoché, ou la sélection
          // vidée : la liste du réducteur suit, bases comprises.
          s.rd.txt = choisisU.slice(0, 11).join(' ');
          s.rd.bases = s.rd.bases.filter(function(n){ return choisisU.indexOf(n) >= 0; });
          s.rd.msg = ''; s.rd.msgErr = false; s.rd.confirme = false;
          if (choisisU.length > 11 && s.syncRd(choisisU.slice(0, 11))) return;
        }
      }
    }
    z.innerHTML = '<div class="et"><span>2</span><b>Les outils</b> <small class="note2">(facultatif)</small></div><div class="oc-bar"><button type="button" data-oc="rep" class="' + (s.ouvert === 'rep' ? 'on' : '') + '">Répartition simple gagnant</button><button type="button" data-oc="rd" class="' + (s.ouvert === 'rd' ? 'on' : '') + '">Réducteur de chevaux</button></div><div class="oc-p"></div>';
    z.querySelectorAll('[data-oc]').forEach(function(b){ b.onclick = function(){ var k = b.getAttribute('data-oc'); s.ouvert = s.ouvert === k ? '' : k; if (s.ouvert === 'rd') s.rd.syncPret = false; NTOC.monter(z, cle, P, choisis, synthese, jouer, dispo, jeux, jouerRep, syncRd); }; });
    if (s.ouvert === 'rep') repRendu(z, s, P); else if (s.ouvert === 'rd') rdRendu(z, s, P);
  } };
})();
