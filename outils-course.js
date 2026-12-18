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

  function etat(cle){ return S[cle] || (S[cle] = { ouvert: '', rep: { lignes: [], mode: 'mise', val: '' }, rd: { txt: '', bases: [], mode: 'multi' } }); }

  // ---------- Répartition ----------
  function repCalc(z, s, cotes){
    var res = z.querySelector('.oc-rres'), ch = [];
    s.rep.lignes.forEach(function(n){ var c = cotes[n]; if (n && c > 1) ch.push({ n: n, c: c }); });
    var v = parseFloat(String(s.rep.val).replace(',', '.'));
    if (ch.length < 2 || !(v > 0)) { res.innerHTML = '<p class="note2">Choisis au moins 2 chevaux qui ont une cote, puis le nombre de neurones.</p>'; return; }
    var inv = ch.reduce(function(a, x){ return a + 1 / x.c; }, 0), K;
    if (s.rep.mode === 'mise') K = v / inv;
    else { if (inv >= 1) { res.innerHTML = '<p class="msg err">Impossible avec ces cotes : on ne peut pas viser un bénéfice sur tous ces chevaux. Retire un cheval.</p>'; return; } K = v / (1 - inv); }
    var tot = 0;
    ch.forEach(function(x){ x.m = Math.max(0.25, Math.round(K / x.c * 4) / 4); tot += x.m; }); // par 0,25 neurone (mise minimum du jeu)
    var h = '<table class="st"><tr><th>Cheval</th><th>Cote</th><th>À jouer</th><th>Si il gagne</th></tr>';
    ch.forEach(function(x){ var enc = x.m * x.c; h += '<tr><td><b>' + x.n + '</b></td><td>' + nr(x.c) + '</td><td><b>' + nr(x.m) + '</b></td><td class="' + (enc - tot >= 0 ? 'pos' : 'neg') + '">' + (enc - tot >= 0 ? '+' : '−') + nr(Math.abs(enc - tot)) + '</td></tr>'; });
    h += '</table><p class="note2">Total : <b>' + nr(tot) + ' neurones</b>. Si aucun ne gagne : −' + nr(tot) + '. Joue chaque cheval en <b>Simple gagnant</b> avec la mise indiquée. Les cotes bougent jusqu\'au départ.</p>';
    res.innerHTML = h;
  }
  function repRendu(z, s, P){
    var cotes = {}; P.forEach(function(p){ if (!p.np && p.cote) cotes[p.n] = +p.cote; });
    var h = '<p class="note2">Touche les chevaux à jouer : leur cote PMU récente est reprise toute seule (elle bouge jusqu\'au départ, recharge la course pour l\'actualiser).</p><div class="oc-ch">' +
      P.filter(function(p){ return !p.np; }).map(function(p){ var on = s.rep.lignes.indexOf(p.n) >= 0; return '<button type="button" data-rn="' + p.n + '" class="' + (on ? 'on' : '') + '">' + p.n + '<small>' + (cotes[p.n] ? nr(cotes[p.n]) : '–') + '</small></button>'; }).join('') + '</div>' +
      '<div class="oc-mode"><label><input type="radio" name="ocm" value="mise"' + (s.rep.mode === 'mise' ? ' checked' : '') + '> Je joue en tout</label><label><input type="radio" name="ocm" value="gain"' + (s.rep.mode === 'gain' ? ' checked' : '') + '> Je veux gagner</label>' +
      ' <input class="oc-val" inputmode="decimal" placeholder="neurones" value="' + E(s.rep.val) + '" style="width:90px"></div><div class="oc-rres"></div>';
    z.querySelector('.oc-p').innerHTML = h;
    z.querySelectorAll('[data-rn]').forEach(function(b){ b.onclick = function(){ var n = +b.getAttribute('data-rn'), k = s.rep.lignes.indexOf(n); if (k >= 0) s.rep.lignes.splice(k, 1); else s.rep.lignes.push(n); b.classList.toggle('on', k < 0); repCalc(z, s, cotes); }; });
    z.querySelectorAll('[name=ocm]').forEach(function(r){ r.onchange = function(){ s.rep.mode = r.value; repCalc(z, s, cotes); }; });
    z.querySelector('.oc-val').oninput = function(){ s.rep.val = this.value; repCalc(z, s, cotes); };
    repCalc(z, s, cotes);
  }

  // ---------- Réducteur ----------
  function rdRendu(z, s, P){
    var ch = nums(s.rd.txt).filter(function(n){ return P.some(function(p){ return p.n === n && !p.np; }); }).slice(0, 11);
    s.rd.bases = s.rd.bases.filter(function(n){ return ch.indexOf(n) >= 0; });
    var ok = ch.length >= 8 && ch.length <= 11;
    // 18/12/2026 : le clavier chiffres du téléphone n'a pas d'espace → on touche les numéros, ou on tape avec le clavier normal
    var h = '<p class="note2">Touche de 8 à 11 chevaux (ou tape-les : 4 7 1 12… avec espaces, virgules ou tirets), puis touche 0 à 3 bases si tu veux.</p>' +
      '<div class="oc-ch oc-pick">' + P.filter(function(p){ return !p.np; }).map(function(p){ return '<button type="button" data-rp="' + p.n + '" class="' + (ch.indexOf(p.n) >= 0 ? 'on' : '') + '">' + p.n + '</button>'; }).join('') + '</div>' +
      '<input class="oc-rdl" inputmode="text" autocomplete="off" value="' + E(s.rd.txt) + '" placeholder="n° des chevaux" style="width:100%;box-sizing:border-box">' +
      '<p class="note2" style="margin:6px 0 2px"><b>Bases</b> (touche un cheval de ta liste) :</p>' +
      '<div class="oc-ch">' + ch.map(function(n){ return '<button type="button" data-rb="' + n + '" class="' + (s.rd.bases.indexOf(n) >= 0 ? 'on' : '') + '">' + n + '</button>'; }).join('') + '</div>' +
      '<p class="note2">' + (ch.length ? ch.length + ' chevaux' + (ok ? '' : ' (il en faut de 8 à 11)') + (s.rd.bases.length ? ' · base' + (s.rd.bases.length > 1 ? 's' : '') + ' : ' + s.rd.bases.join(', ') : ' · sans base') : '') + '</p>';
    if (ok) {
      h += '<div class="oc-mode"><label><input type="radio" name="ocr" value="multi"' + (s.rd.mode === 'multi' ? ' checked' : '') + '> Les 4 premiers ensemble</label><label><input type="radio" name="ocr" value="q45"' + (s.rd.mode === 'q45' ? ' checked' : '') + '> 4 des 5 premiers</label></div>';
      var autres = ch.filter(function(n){ return s.rd.bases.indexOf(n) < 0; }), k = 5 - s.rd.bases.length, T = autres.length >= k ? couvrir(autres, k, s.rd.mode).map(function(t){ return s.rd.bases.concat(t.slice().sort(function(a, b){ return a - b; })); }) : null;
      if (T) h += '<p class="note2"><b>' + T.length + ' tickets de 5</b> : ' + (s.rd.mode === 'multi' ? 'si les 4 premiers sont tous dans ta liste, ils sont ensemble sur au moins un ticket.' : 'si les 5 premiers sont dans ta liste, au moins un ticket en contient 4.') + '</p><table class="st oc-tk">' +
        T.map(function(l, i){ return '<tr><td>' + (i + 1) + '</td>' + l.map(function(n){ return '<td' + (s.rd.bases.indexOf(n) >= 0 ? ' class="b"' : '') + '>' + n + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
    }
    z.querySelector('.oc-p').innerHTML = h;
    var inp = z.querySelector('.oc-rdl');
    inp.onchange = function(){ s.rd.txt = this.value; rdRendu(z, s, P); };
    z.querySelectorAll('[data-rp]').forEach(function(b){ b.onclick = function(){ var n = +b.getAttribute('data-rp'), L = nums(s.rd.txt), k = L.indexOf(n); if (k >= 0) L.splice(k, 1); else if (L.length < 11) L.push(n); s.rd.txt = L.join(' '); rdRendu(z, s, P); }; });
    z.querySelectorAll('[data-rb]').forEach(function(b){ b.onclick = function(){ var n = +b.getAttribute('data-rb'), k = s.rd.bases.indexOf(n); if (k >= 0) s.rd.bases.splice(k, 1); else if (s.rd.bases.length < 3) s.rd.bases.push(n); rdRendu(z, s, P); }; });
    z.querySelectorAll('[name=ocr]').forEach(function(r){ r.onchange = function(){ s.rd.mode = r.value; rdRendu(z, s, P); }; });
  }

  // z : élément où monter les outils ; cle : la course ; P : partants [{n, nom, cote, np}] ; choisis : chevaux déjà choisis par le joueur
  window.NTOC = { monter: function(z, cle, P, choisis){
    if (!z) return;
    var s = etat(cle);
    if (!s.rep.lignes.length && choisis && choisis.length) s.rep.lignes = choisis.slice(0, 6);
    if (!s.rd.txt && choisis && choisis.length >= 8) s.rd.txt = choisis.join(' ');
    z.innerHTML = '<div class="et"><span>2</span><b>Les outils</b> <small class="note2">(facultatif)</small></div><div class="oc-bar"><button type="button" data-oc="rep" class="' + (s.ouvert === 'rep' ? 'on' : '') + '">Répartition simple gagnant</button><button type="button" data-oc="rd" class="' + (s.ouvert === 'rd' ? 'on' : '') + '">Réducteur de chevaux</button></div><div class="oc-p"></div>';
    z.querySelectorAll('[data-oc]').forEach(function(b){ b.onclick = function(){ var k = b.getAttribute('data-oc'); s.ouvert = s.ouvert === k ? '' : k; NTOC.monter(z, cle, P, choisis); }; });
    if (s.ouvert === 'rep') repRendu(z, s, P); else if (s.ouvert === 'rd') rdRendu(z, s, P);
  } };
})();
