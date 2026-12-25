// Turf Pro : affichage d'une fiche (page publique, aperçu du pro, administration)
var NTACT = (function(){
  var TYPES = { eleveur: 'Éleveurs', entraineur: 'Entraîneurs', ecurie: 'Écuries de propriétaires' };
  // photo d'une fiche : numéro (photo envoyée sur le site) ou chemin (fiche préparée par N-TURF)
  function src(p){ return typeof p === 'string' ? p : '/api/acteurs/photo?id=' + p; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function paras(t){ return esc(t).split(/\n{2,}/).map(function(p){ return '<p>' + p.replace(/\n/g, '<br>') + '</p>'; }).join(''); }
  function bloc(titre, t){ return t ? '<div class="bloc"><h3>' + esc(titre) + '</h3>' + paras(t) + '</div>' : ''; }
  var MOT = { eleveur: "Le mot de l'éleveur", entraineur: "Le mot de l'entraîneur", ecurie: "Le mot de l'écurie", hippodrome: "Le mot de la société des courses", ecole: "Le mot de l'école", metier: "Le mot du professionnel" };
  function fiche(f){
    var ph = f.photos || [];
    var h = '<div class="fpro">';
    h += ph.length ? '<img class="photo-une" src="' + src(ph[0]) + '" alt="' + esc((f.legendes && f.legendes[ph[0]]) || '') + '">' + (f.legendes && f.legendes[ph[0]] ? '<p class="note2" style="margin:4px 0 0;text-align:center">' + esc(f.legendes[ph[0]]) + '</p>' : '') : '';
    h += '<div class="tete">' + (f.sousTitre ? '<div class="kick">' + esc(f.sousTitre) + '</div>' : '') +
         '<div class="nom">' + esc(f.nom) + '</div>' + (f.lieu ? '<div class="lieu">' + esc(f.lieu) + '</div>' : '') + '</div>';
    // fiches automatiques de l'annuaire (résultats officiels, victoires, places) — 05/12/2026
    var ann = Array.isArray(f.annuaire) ? f.annuaire : (f.annuaire ? [f.annuaire] : []);
    if (ann.length) h += '<p style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin:8px 0">' + ann.map(function(a){ var t = String(a).slice(0, 3); return '<a class="btn ghost" href="/pro.html?id=' + encodeURIComponent(a) + '">📊 ' + (t === 'ent' ? 'Ses résultats d\'entraîneur' : t === 'joc' ? 'Ses résultats de driver' : t === 'ele' ? 'Ses produits en course' : 'Ses résultats') + '</a>'; }).join('') + '</p>';
    if (f.enPreparation) h += '<div class="bloc"><p style="text-align:center;margin:0">🛠️ Fiche en cours de préparation — photos et présentation à venir.</p></div>';
    h += bloc('Présentation', f.presentation);
    h += bloc(MOT[f.type] || 'Le mot', f.mot);
    if (f.vedette) h += '<div class="bloc vedette"><h3>Notre cheval vedette</h3><div class="cv">' + esc(f.vedette) + '</div>' + (f.vedetteTexte ? paras(f.vedetteTexte) : '') + '</div>';
    if (f.tableau && f.tableau.rows && f.tableau.rows.length) h += '<div class="bloc"><h3>Nos chevaux <small class="note2">' + f.tableau.rows.length + '</small></h3>' + (f.tableau.rows.length > 12 ? '<input type="search" class="tabch-q" placeholder="Chercher un cheval…" oninput="NTACT.filtrer(this)">' : '') + '<div class="tabch-wrap">' + tableau(f.tableau) + '</div></div>';
    if (f.chevaux) h += '<div class="bloc"><h3>' + (f.tableau && f.tableau.rows && f.tableau.rows.length ? 'Autres chevaux' : 'Nos chevaux') + '</h3><div class="puces">' + f.chevaux.split('\n').map(function(c){ c = c.trim(); return c ? '<span>' + esc(c) + '</span>' : ''; }).join('') + '</div></div>';
    if (ph.length > 1) h += '<div class="bloc"><h3>Photos</h3><div class="galerie">' + ph.slice(1).map(function(id){ var lg = f.legendes && f.legendes[id]; return '<a href="' + src(id) + '" target="_blank" rel="noopener"' + (lg ? ' class="leg"' : '') + '><img src="' + src(id) + '" alt="' + esc(lg || '') + '" loading="lazy">' + (lg ? '<span>' + esc(lg) + '</span>' : '') + '</a>'; }).join('') + '</div></div>';
    h += bloc('Annonces', f.annonces);
    h += bloc('Contact', f.contact);
    return h + '</div>';
  }
  // Tableau des chevaux (collé depuis Excel par le pro ou par N-TURF)
  function tableau(t, max){
    var rows = max ? t.rows.slice(0, max) : t.rows;
    return '<table class="tabch"><thead><tr>' + t.cols.map(function(c){ return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function(r){ return '<tr>' + t.cols.map(function(c, i){ return '<td>' + esc(r[i] || '') + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>' +
      (max && t.rows.length > max ? '<p class="note2">… et ' + (t.rows.length - max) + ' autres lignes.</p>' : '');
  }
  function filtrer(inp){
    var q = inp.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    inp.parentNode.querySelectorAll('.tabch tbody tr').forEach(function(tr){ tr.hidden = q && tr.textContent.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().indexOf(q) < 0; });
  }
  function carte(f){
    return '<a class="rub" href="/fiche-acteur.html?id=' + encodeURIComponent(f.id) + '">' + (f.photo ? '<img class="rubimg" src="' + src(f.photo) + '" alt="" loading="lazy">' : '') +
      '<b>' + esc(f.nom) + '</b><span>' + esc([f.sousTitre, f.lieu].filter(Boolean).join(' · ')) + '</span><em>Voir la fiche →</em></a>';
  }
  return { src: src, esc: esc, fiche: fiche, carte: carte, tableau: tableau, filtrer: filtrer, TYPES: TYPES };
})();
