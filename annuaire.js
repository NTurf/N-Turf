// Annuaire automatique des entraîneurs et écuries (04/12/2026) : liste avec recherche, dans tout élément id="annuaire" data-type="entraineur|ecurie"
(function(){
  var z = document.getElementById('annuaire'); if (!z) return;
  var type = z.getAttribute('data-type') || 'entraineur', q = '', tri = 'victoires', page = 0, L = [];
  var pays = /^(SE|FI|NO|DK|BE|DE|NL|HK)$/.test(window.NT_PAYS || '') ? window.NT_PAYS : 'FR', se = pays !== 'FR'; // 05/12/2026 : un annuaire par pays (France, Suède, Finlande)
  function E(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function fr(j){ return j ? j.slice(8, 10) + '/' + j.slice(5, 7) + '/' + j.slice(0, 4) : ''; }
  var TIT = { ecurie: 'Annuaire des écuries', jockey: 'Annuaire des jockeys et drivers', eleveur: 'Annuaire des éleveurs', entraineur: 'Annuaire des entraîneurs' };
  if (se) TIT = { ecurie: 'Annuaire des écuries', jockey: 'Annuaire des jockeys et drivers', eleveur: 'Annuaire des éleveurs', entraineur: 'Annuaire des entraîneurs' };
  var DEUX = /^(FR|BE|DE)$/.test(pays), DISC = pays === 'HK' ? 'Galop' : (function(){ try { return localStorage.getItem('nt_disc') === 'Galop' && DEUX ? 'Galop' : 'Trot'; } catch (e) { return 'Trot'; } })();
  if (!DEUX && pays !== 'HK') DISC = '';
  // onglets : bleu au repos, bleu foncé une fois choisi (Bruno, 05/12/2026)
  function ST(on){ return 'background:' + (on ? '#0B3A8C' : '#1E5BB5') + ';border-color:' + (on ? '#0B3A8C' : '#1E5BB5') + ';color:#fff;box-shadow:none'; }
  z.innerHTML = '<h2>' + (se && window.NT_DRAP ? NT_DRAP(pays) + ' ' : '') + TIT[type] + '</h2>' + (se ?
    (pays === 'NO' ? '<p class="note2">Créé automatiquement à partir des partants officiels des courses norvégiennes publiées par ATG et mis à jour chaque jour : chevaux au départ, résultats officiels.</p>'
      : pays === 'BE' ? '<p class="note2">Créé automatiquement à partir des partants officiels des courses belges (Mons…) publiées par le PMU et mis à jour chaque jour : chevaux au départ, résultats officiels. Beaucoup de pros français y courent : ils ont ici leur fiche belge, séparée de leur fiche française.</p>'
      : pays === 'DK' ? '<p class="note2">Créé automatiquement à partir des partants officiels des courses danoises publiées par ATG et mis à jour chaque jour : chevaux au départ, résultats officiels.</p>'
      : pays === 'FI' ? '<p class="note2">Créé automatiquement à partir des partants officiels des courses finlandaises publiées par ATG (Vermo et les grandes réunions) et mis à jour chaque jour : chevaux au départ, résultats officiels.</p>'
      : '<p class="note2">Créé automatiquement à partir des partants officiels des courses suédoises (ATG) et mis à jour chaque jour : chevaux au départ, résultats officiels.</p>') :
    '<p class="note2">Créé automatiquement à partir des partants officiels des courses françaises (PMU) et mis à jour chaque jour : chevaux au départ, résultats officiels. <b>Les chiffres des cartes sont ceux de 2026</b> ; l\'historique trot, plat et obstacle depuis 2014 se récupère progressivement et apparaît sur chaque fiche.' +
    (type === 'ecurie' ? ' Seules les écuries et sociétés y figurent ; un propriétaire qui court sous son nom peut demander sa page.' : '') +
    (type === 'jockey' ? ' Professionnels et amateurs (repérés dans les courses réservées aux amateurs).' : '') +
    (type === 'eleveur' ? ' L\'éleveur est celui que publient les courses pour chaque cheval ; les chiffres sont ceux des chevaux nés chez lui.' : '') + '</p>') +
    // Trot et Galop dans deux onglets (05/12/2026) : France, Belgique, Allemagne ; Hong Kong n'a que du galop, la Scandinavie et les Pays-Bas que du trot
    (DEUX ? '<div class="anrech" id="anD">' + ['Trot', 'Galop'].map(function(x){ return '<button type="button" class="btn" style="' + ST(x === DISC) + '" data-d="' + x + '">' + (x === 'Galop' ? '🏇 Galop' : '🐎 Trot') + '</button>'; }).join(' ') + '</div>' : '') +
    '<div class="anrech"><input id="anQ" type="search" placeholder="Rechercher un nom…"><select id="anT"><option value="victoires">Les plus victorieux</option><option value="recent">Vus récemment</option><option value="nom">Par nom</option></select></div>' +
    '<div id="anL" class="anl"><p class="note2">Chargement…</p></div><p id="anPlus" hidden><button type="button" class="btn ghost">Voir plus</button></p>';
  function carte(x){
    return '<a class="anc" href="/pro.html?id=' + encodeURIComponent(x.id) + '">' + (x.casaque ? '<img src="' + E(x.casaque) + '" alt="" loading="lazy">' : '') +
      '<b>' + E(x.nom) + '</b><small>' + E(x.disc || '') + (x.amateur ? ' · amateur' : '') + (x.lieu ? ' · ' + E(x.lieu) : '') + '</small><span>' + x.victoires + ' victoire' + (x.victoires > 1 ? 's' : '') + ' · ' + x.places + ' fois dans les 3 · ' + x.partants + ' partant' + (x.partants > 1 ? 's' : '') + (se ? '' : ' en 2026') + '</span><span class="d">Vu le ' + fr(x.dernier) + '</span></a>';
  }
  function charger(plus){
    if (!plus) { page = 0; L = []; }
    fetch('/api/annuaire?type=' + type + (se ? '&pays=' + pays : '') + '&tri=' + tri + '&page=' + page + (DISC ? '&disc=' + DISC : '') + (q ? '&q=' + encodeURIComponent(q) : ''), {cache:'no-store'}).then(function(r){ return r.json(); }).then(function(d){
      L = L.concat(d.fiches || []);
      document.getElementById('anL').innerHTML = L.length ? L.map(carte).join('') : '<p class="empty">' + (q ? 'Aucun nom trouvé.' : 'L\'annuaire se remplit avec les courses du jour : revenez un peu plus tard.') + '</p>';
      document.getElementById('anPlus').hidden = L.length >= d.total;
    }).catch(function(){ document.getElementById('anL').innerHTML = '<p class="empty">Annuaire indisponible pour le moment.</p>'; });
  }
  var t = null;
  document.getElementById('anQ').oninput = function(){ var v = this.value.trim(); clearTimeout(t); t = setTimeout(function(){ q = v; charger(); }, 350); };
  document.getElementById('anT').onchange = function(){ tri = this.value; charger(); };
  document.querySelectorAll('#anD [data-d]').forEach(function(b){ b.onclick = function(){ DISC = b.getAttribute('data-d'); try { localStorage.setItem('nt_disc', DISC); } catch (e) {} document.querySelectorAll('#anD [data-d]').forEach(function(x){ x.setAttribute('style', ST(x === b)); }); charger(); }; });
  document.querySelector('#anPlus button').onclick = function(){ page++; charger(true); };
  charger();
})();
