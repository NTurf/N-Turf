// Statistiques des partants (05/12/2026, à la manière de Paris-Turf) : sous chaque cheval, ses victoires (vert) et ses
// places (jaune, 2e et 3e) sur ses courses connues, avec une barre ; filtres « avec ce driver », « avec cet entraîneur »,
// « sur cet hippodrome » ; tri. En nombres, pas en pourcentages. Utilisé par le course par course français (quinte.js)
// et par le Programme international. Les données viennent de /api/stats-partants (nos annuaires).
// Une course = un bloc qui contient les lignes des chevaux (attribut data-n) et, dans chacune, une case .spb[data-n].
// Lien vers la fiche d'un pro (même identifiant que l'annuaire) — aussi défini dans quinte.js
if (!window.lienPro) window.lienPro = function(type, nom){
  var id = type.slice(0, 3) + '-' + String(nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  var e = String(nom || '').replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; });
  return nom ? '<a class="lpro" style="color:inherit;text-decoration:underline dotted" href="/pro.html?id=' + encodeURIComponent(id) + '">' + e + '</a>' : '';
};
var NTSP = (function(){
  var css = document.createElement('style');
  css.textContent = '.spbar{display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin:6px 0;font-size:12.5px}.spbar b{color:#4a5a78;margin-right:2px}' +
    '.spbar select{border:1.5px solid #1E5BB5;background:#fff;color:#0D1E3D;border-radius:10px;padding:2px 4px;font:inherit;font-weight:700;max-width:58vw}.spbar label{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}' +
    '.spbar button{border:1.5px solid #1E5BB5;background:#fff;color:#0D1E3D;border-radius:14px;padding:2px 9px;font:inherit;font-weight:700;cursor:pointer}.spbar button.on{background:#1E5BB5;color:#fff}' +
    '.spb{display:block;font-size:12px;margin-top:2px;line-height:1.3}.spb .v{color:#157a3a;font-weight:800}.spb .p{color:#A87C06;font-weight:800}.spb .c{color:#6B7A99}' +
    '.spb .br{display:inline-block;width:70px;height:6px;border-radius:3px;background:#E3E8F0;vertical-align:middle;margin-left:5px;overflow:hidden;white-space:nowrap}' +
    '.spb .br i{display:inline-block;height:6px;vertical-align:top}.spb .br i.g{background:#2E9B57}.spb .br i.j{background:#E5C15A}' +
    '.spb .rk{color:#0D1E3D;font-weight:800;white-space:nowrap}.spb .rk.best{background:#0D1E3D;color:#fff;border-radius:6px;padding:0 5px}.spbar .aide{flex-basis:100%;color:#6B7A99;font-size:11.5px}';
  document.head.appendChild(css);
  var FIL = [['tout', 'Toutes ses courses'], ['driver', 'Avec ce driver'], ['entr', 'Avec cet entraîneur'], ['hippo', 'Sur cet hippodrome']];
  var TRI = [['n', 'N°'], ['v', 'Victoires'], ['p', 'Placés'], ['vp', 'V + P'], ['c', 'Courses'], ['rk', '⏱ Chrono']];
  // chrono (06/12/2026) : meilleure réduction kilométrique connue, 73800 → 1'13"8
  function rkTxt(ms){ var m = Math.floor(ms / 60000), sec = Math.floor((ms % 60000) / 1000), di = Math.round((ms % 1000) / 100); if (di === 10) { di = 0; sec++; } return m + "'" + (sec < 10 ? '0' : '') + sec + '"' + di; }
  function filtres(D){ return D.musique ? [['tout', 'Ses dernières courses (musique)']] : D.partiel ? FIL.slice(0, 1) : D.dist ? FIL.concat([['dist', 'Sur cette distance (' + Number(D.dist).toLocaleString('fr-FR') + ' m)']]) : FIL; }
  function meilleur(D, f){ var b = 0; Object.keys(D.chevaux || {}).forEach(function(n){ var x = D.chevaux[n] && D.chevaux[n][f]; if (x && x.rk && (!b || x.rk < b)) b = x.rk; }); return b; }
  var etat = { f: 'tout', t: 'n' }, MEM = {};
  try { var m = JSON.parse(localStorage.getItem('ntsp') || '{}'); if (m.f) etat.f = m.f; if (m.t) etat.t = m.t; } catch (e) {}
  function ligne(s, f, best){
    var x = s && s[f];
    if (!x) return '';
    var j = s.jours !== null && s.jours !== undefined ? ' <span class="c">· dernière course il y a ' + s.jours + ' j</span>' : '';
    if (!x.c) return '<span class="c">' + (f === 'tout' ? 'Aucune course connue' : 'Aucune course dans ces conditions') + '</span>' + j;
    var g = Math.round(x.v / x.c * 70), y = Math.round(x.p / x.c * 70);
    var rk = x.rk ? ' <span class="rk' + (x.rk === best ? ' best' : '') + '" title="Meilleure réduction kilométrique connue">⏱ ' + rkTxt(x.rk) + '</span>' : '';
    return '<span class="v">' + x.v + ' V</span> <span class="p">' + x.p + ' P</span> <span class="c">sur ' + x.c + ' course' + (x.c > 1 ? 's' : '') + '</span><span class="br"><i class="g" style="width:' + g + 'px"></i><i class="j" style="width:' + y + 'px"></i></span>' + rk + j;
  }
  function val(s, t, f){ var x = s && s[f || etat.f]; if (!x) return t === 'rk' ? -1e12 : -1; if (t === 'rk') return x.rk ? -x.rk : -1e11; return t === 'v' ? x.v : t === 'p' ? x.p : t === 'vp' ? x.v + x.p : x.c; }
  function dessiner(z, D){
    var bar = z.querySelector('.spbar');
    if (!bar) { bar = document.createElement('div'); bar.className = 'spbar'; var zone = z.querySelector('.spzone'), first = z.querySelector('[data-n]'); if (zone) zone.appendChild(bar); else if (first) first.parentNode.insertBefore(bar, first); else return; }
    var fil = filtres(D), f0 = fil.some(function(x){ return x[0] === etat.f; }) ? etat.f : 'tout', best = meilleur(D, f0);
    // 06/12/2026 (Bruno : « sur ordi impec, mais sur tel ça bouffe beaucoup de place ») : boutons sur ordinateur,
    // deux listes déroulantes sur une ligne sur téléphone (écran de moins de 700 px)
    if (window.innerWidth >= 700 || window.NTSP_BOUTONS_TEL) {
      bar.innerHTML = '<b>Stats</b>' + fil.map(function(x){ return '<button type="button" data-spf="' + x[0] + '"' + (f0 === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') +
        ' <b>Trier</b>' + TRI.map(function(x){ return '<button type="button" data-spt="' + x[0] + '"' + (etat.t === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') +
        (best ? '<span class="aide">⏱ = meilleure réduction kilométrique connue' + (D.spec ? ' (' + String(D.spec).toLowerCase() + ')' : '') + ' ; en foncé, la plus rapide de la course.</span>' : '');
      bar.querySelectorAll('button').forEach(function(bt){ bt.onclick = function(e){ e.preventDefault(); e.stopPropagation();
        if (bt.getAttribute('data-spf')) etat.f = bt.getAttribute('data-spf'); if (bt.getAttribute('data-spt')) etat.t = bt.getAttribute('data-spt');
        try { localStorage.setItem('ntsp', JSON.stringify(etat)); } catch (er) {}
        document.querySelectorAll('[data-ntsp]').forEach(function(o){ if (o._ntsp) dessiner(o, o._ntsp); }); }; });
    } else {
    bar.innerHTML = '<label><b>📊 Stats</b><select data-sp="f">' + fil.map(function(x){ return '<option value="' + x[0] + '"' + (f0 === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label>' +
      '<label><b>Trier</b><select data-sp="t">' + TRI.map(function(x){ return '<option value="' + x[0] + '"' + (etat.t === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label>' +
      (best && etat.t === 'rk' ? '<span class="aide">⏱ = meilleure réduction kilométrique connue' + (D.spec ? ' (' + String(D.spec).toLowerCase() + ')' : '') + ' ; en foncé, la plus rapide de la course.</span>' : '');
    bar.querySelectorAll('select').forEach(function(sel){ sel.onclick = function(e){ e.stopPropagation(); }; sel.onchange = function(){
      if (sel.getAttribute('data-sp') === 'f') etat.f = sel.value; else etat.t = sel.value;
      try { localStorage.setItem('ntsp', JSON.stringify(etat)); } catch (er) {}
      document.querySelectorAll('[data-ntsp]').forEach(function(o){ if (o._ntsp) dessiner(o, o._ntsp); }); }; });
    }
    z.querySelectorAll('.spb[data-n]').forEach(function(c){ c.innerHTML = ligne(D.chevaux[c.getAttribute('data-n')], f0, best); });
    // tri des lignes (les lignes de chevaux sont des frères dans le même parent)
    var rows = Array.prototype.slice.call(z.querySelectorAll('[data-n]:not(.spb)'));
    if (!rows.length) return;
    var par = rows[0].parentNode;
    rows.sort(function(a, b){
      var na = +a.getAttribute('data-n'), nb = +b.getAttribute('data-n');
      if (etat.t === 'n') return na - nb;
      return val(D.chevaux[nb], etat.t, f0) - val(D.chevaux[na], etat.t, f0) || na - nb;
    }).forEach(function(r){ par.appendChild(r); });
  }
  // visiteur non inscrit : l'outil se voit, mais il ne fonctionne pas et les chiffres restent cachés
  function verrou(z){
    var bar = z.querySelector('.spbar');
    if (!bar) { bar = document.createElement('div'); bar.className = 'spbar'; var zone = z.querySelector('.spzone'), first = z.querySelector('[data-n]'); if (zone) zone.appendChild(bar); else if (first) first.parentNode.insertBefore(bar, first); else return; }
    if (window.innerWidth >= 700 || window.NTSP_BOUTONS_TEL) bar.innerHTML = '<b>Stats</b>' + FIL.map(function(x){ return '<button type="button" disabled style="opacity:.55;cursor:not-allowed">' + x[1] + '</button>'; }).join('') +
      ' <b>Trier</b>' + TRI.map(function(x){ return '<button type="button" disabled style="opacity:.55;cursor:not-allowed">' + x[1] + '</button>'; }).join('') +
      '<span style="flex-basis:100%;font-weight:700;color:#0e2a5c">🔒 <a href="/inscription.html">Inscris-toi gratuitement</a> pour voir les statistiques de chaque cheval (victoires, places, avec ce driver, cet entraîneur, sur cet hippodrome).</span>';
    else bar.innerHTML = '<label><b>📊 Stats</b><select disabled style="opacity:.55">' + FIL.map(function(x){ return '<option>' + x[1] + '</option>'; }).join('') + '</select></label>' +
      '<label><b>Trier</b><select disabled style="opacity:.55">' + TRI.map(function(x){ return '<option>' + x[1] + '</option>'; }).join('') + '</select></label>' +
      '<span style="flex-basis:100%;font-weight:700;color:#0e2a5c">🔒 <a href="/inscription.html">Inscris-toi gratuitement</a> pour voir les statistiques de chaque cheval (victoires, places, avec ce driver, cet entraîneur, sur cet hippodrome).</span>';
  }
  // z : le bloc de la course ; url : l'adresse de /api/stats-partants ; chargé quand le bloc devient visible
  function brancher(z, url){
    if (!z || z._ntspUrl === url) return;
    z._ntspUrl = url; z.setAttribute('data-ntsp', '1');
    if (MEM[url] && Date.now() - MEM[url].t < 10 * 60000) { if (MEM[url].D.verrou) verrou(z); else { z._ntsp = MEM[url].D; dessiner(z, MEM[url].D); } return; }
    var go = function(){
      fetch(url, {cache:'no-store'}).then(function(r){ return r.json(); }).then(function(D){
        if (D && D.verrou) { MEM[url] = { t: Date.now(), D: D }; verrou(z); return; }
        if (!D || !D.chevaux || !Object.keys(D.chevaux).length) return;
        MEM[url] = { t: Date.now(), D: D }; z._ntsp = D; dessiner(z, D);
      }).catch(function(){});
    };
    if ('IntersectionObserver' in window) { var io = new IntersectionObserver(function(es){ if (es.some(function(e){ return e.isIntersecting; })) { io.disconnect(); go(); } }); io.observe(z); }
    else go();
  }
  // branchement automatique : tout bloc portant data-spurl (ajouté par les pages au moment de dessiner une course)
  function scanner(){ document.querySelectorAll('[data-spurl]').forEach(function(z){ brancher(z, z.getAttribute('data-spurl')); }); }
  if (window.MutationObserver) new MutationObserver(function(){ scanner(); }).observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(scanner, 0);
  return { brancher: brancher };
})();
