// Outils N-TURF : Estimateur de report (1 à 4 courses d'une même réunion)
// Le joueur choisit ses chevaux, ses combinaisons (G→G, G→P, P→G, P→P…), sa mise et la part reportée.
// Avant la course : cote PMU en direct (gagnant), placé estimé ; tout est modifiable.
// Après la course : le vrai rapport PMU remplace l'estimation. Rapport absent alors que l'arrivée est connue = « en attente ».
(function(){
  var MAXJ = 4;
  var S = { jour: 0, reu: null, courses: [], jambes: [], part: 1, base: 'encaisse', mise: 1, decoches: {} };
  function $(id){ return document.getElementById(id); }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function eur(v){ return (Math.round(v*100)/100).toFixed(2).replace('.', ',') + ' €'; }
  function eurS(v){ return (v >= 0 ? '+' : '−') + eur(Math.abs(v)); }
  function num(v){ var x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(x) ? x : null; }
  function fmt(v){ return v == null ? '' : String(Math.round(v*100)/100).replace('.', ','); }
  function dateFr(dec){ var d = new Date(Date.now() + dec*86400000); return d.toLocaleDateString('fr-FR', {timeZone:'Europe/Paris', day:'2-digit', month:'2-digit', year:'numeric'}); }
  // Placé estimé à partir de la cote gagnant (le PMU ne publie pas de cote placé en direct) : approximation modifiable
  function placeEstime(g){ if (!(g > 1)) return null; return Math.max(1.1, Math.round((1 + (g - 1) / 4.5) * 10) / 10); }
  function jambeVide(){ return { course: '', n: '', G: true, P: true, coteG: '', coteP: '', gMain: false, pMain: false }; }

  // ---------- Données PMU ----------
  function chargerProgramme(){
    var z = $('epReus');
    z.innerHTML = '<span class="note2">Programme PMU…</span>';
    fetch('/api/pmu/programme?date=' + encodeURIComponent(dateFr(S.jour))).then(function(r){ return r.json(); }).then(function(d){
      var L = (d.reunions || []);
      z.innerHTML = L.map(function(r, i){ return '<button type="button" class="pill" data-i="'+i+'">R'+r.r+' '+esc(r.h)+'</button>'; }).join('') +
        '<button type="button" class="pill" data-i="libre">Je tape tout moi-même</button>';
      z.querySelectorAll('button').forEach(function(b){
        b.onclick = function(){
          z.querySelectorAll('button').forEach(function(x){ x.classList.toggle('on', x === b); });
          var i = b.getAttribute('data-i');
          S.jambes = [jambeVide(), jambeVide()]; S.decoches = {};
          if (i === 'libre') { S.reu = { libre: true }; S.courses = []; rendre(); return; }
          S.reu = L[+i]; chargerReunion();
        };
      });
      if (!L.length) z.innerHTML = '<span class="empty">Pas de programme PMU pour ce jour.</span> <button type="button" class="pill" data-i="libre">Je tape tout moi-même</button>';
    }).catch(function(){ z.innerHTML = '<span class="empty">Programme PMU indisponible pour le moment.</span>'; });
  }
  function chargerReunion(){
    if (!S.reu || S.reu.libre) return;
    $('epMsg').textContent = 'Partants et cotes PMU…';
    fetch('/api/pmu/reunion?date=' + encodeURIComponent(dateFr(S.jour)) + '&hippo=' + encodeURIComponent(S.reu.h) + '&r=' + S.reu.r).then(function(r){ return r.json(); }).then(function(d){
      if (!d.trouve) { $('epMsg').textContent = 'Réunion introuvable au PMU.'; S.courses = []; rendre(); return; }
      S.courses = d.courses || [];
      $('epMsg').textContent = '✓ Données PMU à ' + new Date().toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'}) + '. Les cotes bougent jusqu\'au départ : actualise juste avant de jouer.';
      rendre();
    }).catch(function(){ $('epMsg').textContent = 'Données PMU indisponibles pour le moment.'; rendre(); });
  }
  function courseDe(j){ var c = parseInt(j.course, 10); return S.courses.filter(function(x){ return x.num === c; })[0] || null; }
  function partantDe(j){ var c = courseDe(j), n = parseInt(j.n, 10); return c && n ? (c.partants || []).filter(function(p){ return p.n === n; })[0] || null : null; }

  // Rapport d'une jambe pour « G » ou « P » : { r: rapport pour 1 €, reel: bool } ; r = 0 perdu ; r = null en attente / manquant
  function rapport(j, t){
    var c = courseDe(j), n = parseInt(j.n, 10), p = partantDe(j);
    if (c && p && p.np) return { r: 1, reel: true, np: true };
    if (c && c.arrivee && c.arrivee.length && n) {
      var raps = c.rapports || [];
      if (!raps.length) return { r: null, reel: true, attente: true };
      if (t === 'G') {
        var g = raps.filter(function(x){ return x.nom === 'Gagnant' && (x.comb ? x.comb.indexOf(n) >= 0 : c.arrivee[0] === n); })[0];
        if (g) return { r: g.euros, reel: true };
        // dead-heat sans combinaison lisible : gagnant en tête mais pas de rapport → en attente, jamais perdu
        if (c.arrivee[0] === n) return { r: null, reel: true, attente: true };
        return { r: 0, reel: true };
      }
      var pl = raps.filter(function(x){ return /^Placé/.test(x.nom) && ((x.comb && x.comb.indexOf(n) >= 0) || (String(x.nom).replace(/\D+/g, ' ').trim().split(' ').map(Number).indexOf(n) >= 0)); })[0];
      if (pl) return { r: pl.euros, reel: true };
      var nbPl = raps.filter(function(x){ return /^Placé/.test(x.nom); }).length;
      if (nbPl && c.arrivee.slice(0, nbPl).indexOf(n) < 0) return { r: 0, reel: true };
      return { r: null, reel: true, attente: true };
    }
    var v = num(t === 'G' ? j.coteG : j.coteP);
    return { r: v && v >= 1 ? v : null, reel: false };
  }

  // Remplit les cotes depuis le PMU (sauf si le joueur les a tapées lui-même)
  function remplirCotes(j){
    var p = partantDe(j);
    if (!p) return;
    if (!j.gMain) j.coteG = p.cote ? fmt(p.cote) : '';
    if (!j.pMain) j.coteP = p.cote ? fmt(placeEstime(p.cote)) : '';
  }

  // ---------- Calcul ----------
  function chemins(){
    var J = S.jambes.filter(function(j){ return parseInt(j.n, 10) > 0 && (j.G || j.P); });
    var out = [[]];
    J.forEach(function(j, i){
      var nv = [];
      out.forEach(function(ch){ if (j.G) nv.push(ch.concat([{ j: j, t: 'G', i: i }])); if (j.P) nv.push(ch.concat([{ j: j, t: 'P', i: i }])); });
      out = nv;
    });
    return J.length ? out : [];
  }
  function cle(ch){ return ch.map(function(x){ return x.i + x.t; }).join('-'); }
  function calcul(ch){
    var amt = S.mise, banque = 0, attente = false, estime = false, detail = [];
    for (var k = 0; k < ch.length; k++){
      var x = ch[k], R = rapport(x.j, x.t);
      if (R.r == null) { attente = !!R.attente; detail.push(R.attente ? 'en attente' : 'cote ?'); return { banque: banque, attente: true, manque: !R.attente, estime: estime, detail: detail, fin: amt }; }
      if (!R.reel) estime = true;
      if (R.r === 0) { detail.push('perdu'); return { banque: banque, perdu: true, estime: estime, detail: detail }; }
      var enc = amt * R.r;
      detail.push((R.np ? 'NP remboursé' : (R.reel ? '' : '≈ ') + fmt(R.r)) + ' → ' + eur(enc));
      if (k === ch.length - 1) { banque += enc; break; }
      var rep = S.base === 'gain' ? Math.floor(amt + Math.max(0, enc - amt) * S.part) : Math.floor(enc * S.part);
      if (rep > enc) rep = Math.floor(enc);
      banque += enc - rep; amt = rep;
      if (amt <= 0) { detail.push('rien à reporter'); return { banque: banque, estime: estime, detail: detail }; }
    }
    return { banque: banque, estime: estime, detail: detail };
  }

  // ---------- Affichage ----------
  function optsCourses(sel, avant){
    return '<option value="">Course…</option>' + S.courses.filter(function(c){ return !(avant > 0) || c.num > avant; }).map(function(c){
      return '<option value="'+c.num+'"'+(String(c.num) === String(sel) ? ' selected' : '')+'>C'+c.num+(c.heure ? ' · ' + new Date(c.heure).toLocaleTimeString('fr-FR', {timeZone:'Europe/Paris', hour:'2-digit', minute:'2-digit'}) : '')+(c.arrivee && c.arrivee.length ? ' · courue' : '')+'</option>';
    }).join('');
  }
  function optsChevaux(j){
    var c = courseDe(j);
    if (!c) return '<option value="">Cheval…</option>';
    return '<option value="">Cheval…</option>' + (c.partants || []).map(function(p){
      return '<option value="'+p.n+'"'+(String(p.n) === String(j.n) ? ' selected' : '')+(p.np ? ' disabled' : '')+'>'+p.n+' '+esc(p.nom)+(p.np ? ' (NP)' : (p.cote ? ' · ' + fmt(p.cote) : ''))+'</option>';
    }).join('');
  }
  function rendre(){
    var z = $('epJambes');
    if (!S.reu) { z.innerHTML = ''; $('epOut').innerHTML = ''; $('epReg').hidden = true; return; }
    $('epReg').hidden = false;
    var libre = !!S.reu.libre;
    // cotes reprises du PMU, sauf celles que le joueur a tapées lui-même
    if (!libre) S.jambes.forEach(function(j){ if (j.n) remplirCotes(j); });
    z.innerHTML = S.jambes.map(function(j, i){
      var prec = i > 0 ? parseInt(S.jambes[i-1].course, 10) || 0 : 0;
      var c = libre ? null : courseDe(j), info = '';
      if (c && c.arrivee && c.arrivee.length) {
        var g = rapport(j, 'G'), p = rapport(j, 'P');
        info = '<p class="note2">Arrivée : <b>' + c.arrivee.slice(0, 4).join(' - ') + '</b>' + (j.n ? ' · n°' + esc(j.n) + ' : ' + (g.r > 0 ? 'gagnant ' + fmt(g.r) + ' / ' : '') + (p.r > 0 ? 'placé ' + fmt(p.r) : (g.attente || p.attente ? 'rapports en attente' : (p.np ? 'non-partant, remboursé' : 'non placé'))) : '') + '</p>';
      }
      return '<div class="card" style="margin:8px 0;padding:10px">' +
        '<p class="sub" style="margin-top:0"><b>Course ' + (i+1) + '</b>' + (i > 0 ? ' <button type="button" class="btn ghost" data-x="'+i+'" style="float:right;padding:2px 8px">Retirer</button>' : '') + '</p>' +
        (libre
          ? '<div class="addrow"><input data-k="course" data-i="'+i+'" inputmode="numeric" placeholder="Course n° (facultatif)" value="'+esc(j.course)+'"><input data-k="n" data-i="'+i+'" inputmode="numeric" placeholder="Cheval n°" value="'+esc(j.n)+'"></div>'
          : '<div class="addrow"><select data-k="course" data-i="'+i+'" style="padding:8px;border-radius:8px;font:inherit;font-weight:700">' + optsCourses(j.course, prec) + '</select>' +
            '<select data-k="n" data-i="'+i+'" style="padding:8px;border-radius:8px;font:inherit;font-weight:700;flex:1">' + optsChevaux(j) + '</select></div>') +
        '<div class="pills"><button type="button" class="pill'+(j.G ? ' on' : '')+'" data-t="G" data-i="'+i+'">Gagnant</button><button type="button" class="pill'+(j.P ? ' on' : '')+'" data-t="P" data-i="'+i+'">Placé</button></div>' +
        '<table class="rept"><thead><tr><th>Cote gagnant</th><th>Cote placé</th></tr></thead><tbody><tr>' +
        '<td><input data-k="coteG" data-i="'+i+'" inputmode="decimal" placeholder="ex. 5,2" value="'+esc(j.coteG)+'"></td>' +
        '<td><input data-k="coteP" data-i="'+i+'" inputmode="decimal" placeholder="ex. 1,9" value="'+esc(j.coteP)+'"></td></tr></tbody></table>' +
        info + '</div>';
    }).join('') + (S.jambes.length < MAXJ ? '<p><button type="button" class="btn ghost" id="epAdd">+ Ajouter une course (' + MAXJ + ' au maximum)</button></p>' : '');
    // événements
    z.querySelectorAll('select[data-k], input[data-k]').forEach(function(el){
      var ev = el.tagName === 'SELECT' ? 'onchange' : 'oninput';
      el[ev] = function(){
        var j = S.jambes[+el.getAttribute('data-i')], k = el.getAttribute('data-k');
        j[k] = el.value;
        if (k === 'coteG') { j.gMain = true; if (!j.pMain) { var g = num(el.value); j.coteP = g ? fmt(placeEstime(g)) : ''; var ip = z.querySelector('input[data-k=coteP][data-i="'+el.getAttribute('data-i')+'"]'); if (ip) ip.value = j.coteP; } }
        if (k === 'coteP') j.pMain = true;
        if (k === 'course') { j.n = ''; j.gMain = j.pMain = false; j.coteG = j.coteP = ''; }
        if (k === 'n' && !libre) { j.gMain = j.pMain = false; remplirCotes(j); }
        S.decoches = {};
        if (el.tagName === 'SELECT') rendre(); else calculer();
      };
    });
    z.querySelectorAll('[data-t]').forEach(function(b){ b.onclick = function(){ var j = S.jambes[+b.getAttribute('data-i')]; j[b.getAttribute('data-t')] = !j[b.getAttribute('data-t')]; S.decoches = {}; rendre(); }; });
    z.querySelectorAll('[data-x]').forEach(function(b){ b.onclick = function(){ S.jambes.splice(+b.getAttribute('data-x'), 1); S.decoches = {}; rendre(); }; });
    if ($('epAdd')) $('epAdd').onclick = function(){ S.jambes.push(jambeVide()); rendre(); };
    calculer();
  }
  function calculer(){
    var out = $('epOut'), CH = chemins();
    var nbJ = S.jambes.filter(function(j){ return parseInt(j.n, 10) > 0 && (j.G || j.P); }).length;
    if (!CH.length) { out.innerHTML = '<p class="empty">Choisis au moins un cheval, en gagnant et/ou en placé.</p>'; return; }
    var lignes = [], mise = 0, retour = 0, attente = 0, manque = 0, estime = false;
    CH.forEach(function(ch){
      var k = cle(ch), on = !S.decoches[k], r = calcul(ch);
      var nom = ch.map(function(x){ return (x.j.course ? 'C' + esc(x.j.course) + ' ' : '') + 'n°' + esc(x.j.n) + ' ' + x.t; }).join(' → ');
      if (on) { mise += S.mise; if (r.attente) { if (r.manque) manque++; else attente++; } else retour += r.banque; if (r.estime) estime = true; }
      var res = r.attente ? (r.manque ? '<span class="note2">cote ?</span>' : '<span class="note2">en attente</span>') : '<b>' + eur(r.banque) + '</b>';
      lignes.push('<tr style="'+(on ? '' : 'opacity:.45')+'"><td><input type="checkbox" data-c="'+k+'"'+(on ? ' checked' : '')+'></td><td><b>'+nom+'</b><div class="note2">'+r.detail.map(esc).join(' · ')+'</div></td><td class="rm">'+res+'</td></tr>');
    });
    var nbOn = CH.filter(function(ch){ return !S.decoches[cle(ch)]; }).length;
    var net = retour - mise, fini = !attente && !manque;
    var h = '<p class="sub"><b>' + nbOn + ' combinaison' + (nbOn > 1 ? 's' : '') + ' jouée' + (nbOn > 1 ? 's' : '') + ' sur ' + CH.length + '</b> — ' + (nbJ > 1 ? 'décoche celles que tu ne joues pas.' : 'pari simple (une seule course).') + '</p>' +
      '<table class="rept"><thead><tr><th></th><th>Combinaison</th><th style="text-align:right">Retour</th></tr></thead><tbody>' + lignes.join('') + '</tbody></table>' +
      '<div class="card" style="margin-top:10px;padding:10px"><div style="display:flex;justify-content:space-between"><span>Mise</span><b>' + eur(mise) + '</b></div>' +
      '<div style="display:flex;justify-content:space-between"><span>Retour' + (estime ? ' estimé' : '') + (fini ? '' : ' (calculé)') + '</span><b>' + eur(retour) + '</b></div>' +
      (fini ? '<div style="display:flex;justify-content:space-between"><span>Net</span><b style="color:' + (net >= 0 ? '#1f8a4c' : '#c62832') + '">' + eurS(net) + '</b></div>' : '<p class="note2">' + (attente ? attente + ' combinaison(s) en attente des rapports PMU. ' : '') + (manque ? manque + ' combinaison(s) sans cote : tape-la.' : '') + '</p>') +
      '</div><p class="note2">' + (estime ? '≈ = estimation avec les cotes du moment ; le placé est estimé à partir de la cote gagnant (le PMU ne donne pas de cote placé avant la course) : corrige-le si tu as mieux. ' : '') + 'Dès qu\'une course est courue, le vrai rapport PMU remplace l\'estimation. Le montant reporté est arrondi à l\'euro inférieur ; le reste va en banque.</p>';
    out.innerHTML = h;
    out.querySelectorAll('[data-c]').forEach(function(cb){ cb.onchange = function(){ if (cb.checked) delete S.decoches[cb.getAttribute('data-c')]; else S.decoches[cb.getAttribute('data-c')] = 1; calculer(); }; });
  }

  function init(){
    if (!$('pRp')) return;
    $('epJ0').onclick = function(){ S.jour = 0; this.classList.add('on'); $('epJ1').classList.remove('on'); S.reu = null; rendre(); chargerProgramme(); };
    $('epJ1').onclick = function(){ S.jour = 1; this.classList.add('on'); $('epJ0').classList.remove('on'); S.reu = null; rendre(); chargerProgramme(); };
    $('epMaj').onclick = function(){ S.jambes.forEach(function(j){ j.gMain = j.pMain = false; }); chargerReunion(); };
    document.querySelectorAll('[data-part]').forEach(function(b){ b.onclick = function(){ S.part = +b.getAttribute('data-part'); document.querySelectorAll('[data-part]').forEach(function(x){ x.classList.toggle('on', x === b); }); calculer(); }; });
    $('epMise').oninput = function(){ var v = Math.floor(num(this.value) || 0); S.mise = v > 0 ? v : 1; calculer(); };
    // le programme n'est demandé qu'à l'ouverture de l'onglet (économie d'appels au site)
    var t = document.querySelector('.otab[data-p=pRp]'), fait = false;
    if (t) t.addEventListener('click', function(){ if (!fait) { fait = true; chargerProgramme(); } });
  }
  window.NTReport = { demarrer: init, _test: { calcul: function(ch){ return calcul(ch); }, S: S, placeEstime: placeEstime } };
})();
