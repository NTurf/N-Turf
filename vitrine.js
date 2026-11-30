// Vitrine « Les fiches des membres du jour » : les en-têtes miniatures des membres qui ont publié.
// S'affiche dans tout élément id="vitrineMembres" (accueil, Pronostics, page des fiches).
(function(){
  function E(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function iso(k){ return new Date(Date.now() + k*86400000).toLocaleDateString('fr-CA', {timeZone:'Europe/Paris'}); }
  function Fe(x){ return (Math.round(x * 100) / 100).toFixed(2).replace('.', ',') + ' €'; }
  function net(b){ if (!b || !b.mise) return '<span style="color:#7586A3">pas encore de résultat</span>'; var n = b.net; return 'mise ' + Fe(b.mise) + ' · net <b class="' + (n > 0 ? 'pos' : n < 0 ? 'neg' : '') + '">' + (n > 0 ? '+' : n < 0 ? '−' : '') + Fe(Math.abs(n)) + '</b>'; }
  window.NT_ENTETE = function(m, jour, legende){
    return '<a class="ment" href="/fiche-pronos.html?p=' + encodeURIComponent(m.pseudo) + (jour ? '&jour=' + jour : '') + '"><div class="mh">' + E(m.pseudo) + '</div><div class="mb">' +
      '<div class="dv">' + E(m.devise || '') + '</div><div>' + E(legende) + '</div><div>Mois : ' + net(m.mois) + '</div></div></a>';
  };
  var zone = document.getElementById('vitrineMembres');
  if (!zone) return;
  var titre = zone.getAttribute('data-titre') !== 'non';
  Promise.all([iso(0), iso(1)].map(function(j){ return fetch('/api/fiches?vitrine=' + j, {credentials:'same-origin'}).then(function(r){ return r.json(); }); })).then(function(t){
    var a = t[0], d = t[1], h = titre ? '<h2 style="margin:0 0 4px">Les fiches des membres du jour</h2>' : '';
    if (!a.connecte) {
      var n = (a.nb || 0) + (d.nb || 0);
      zone.innerHTML = h + '<p class="vit-vide">' + (n ? n + ' fiche' + (n > 1 ? 's' : '') + ' de membres publiée' + (n > 1 ? 's' : '') + ' pour aujourd\'hui et demain. ' : 'Chaque membre a sa propre fiche pour publier ses pronostics. ') +
        '<a href="/inscription.html">Inscris-toi gratuitement</a> pour les lire et publier la tienne.</p>';
      return;
    }
    function bloc(x, jour, quand){ return '<div class="vit">' + x.membres.map(function(m){ return NT_ENTETE(m, jour, m.n + ' publication' + (m.n > 1 ? 's' : '') + ' ' + quand); }).join('') + '</div>'; }
    h += a.membres.length ? bloc(a, a.jour, 'aujourd\'hui') : '<p class="vit-vide">Pas encore de fiche publiée aujourd\'hui. Sois le premier !</p>';
    if (d.membres.length) h += '<div class="vit-t">Déjà publiées pour demain</div>' + bloc(d, d.jour, 'demain');
    h += '<p style="margin:8px 0 0"><a class="btn" href="/fiche-pronos.html?p=' + encodeURIComponent(a.moiPseudo) + '#publier">Publier ma fiche</a> <a class="btn ghost" href="/fiches-membres.html">Toutes les fiches</a></p>';
    zone.innerHTML = h;
  }).catch(function(){ zone.hidden = true; });
})();
