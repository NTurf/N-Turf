// Coulisses des Courses : affichage d'une fiche (page publique, aperçu du pro, administration)
var NTACT = (function(){
  var TYPES = { eleveur: 'Éleveurs', entraineur: 'Entraîneurs', ecurie: 'Écuries de propriétaires' };
  // photo d'une fiche : numéro (photo envoyée sur le site) ou chemin (fiche préparée par N-TURF)
  function src(p){ return typeof p === 'string' ? p : '/api/acteurs/photo?id=' + p; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function paras(t){ return esc(t).split(/\n{2,}/).map(function(p){ return '<p>' + p.replace(/\n/g, '<br>') + '</p>'; }).join(''); }
  function bloc(titre, t){ return t ? '<div class="bloc"><h3>' + esc(titre) + '</h3>' + paras(t) + '</div>' : ''; }
  // Infos fraîches des chevaux (25/12/2026) : dernière course, gains, musique, prochain départ,
  // ajoutés par le serveur à la consultation (le tableau Excel du pro, lui, reste figé à sa saisie)
  function cle(s){ return String(s || '').replace(/[’‘]/g, "'").normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim(); }
  function jourFr(j){ return j ? j.slice(8, 10) + '/' + j.slice(5, 7) + '/' + j.slice(0, 4) : ''; }
  function fraisDe(f, nom){ return (f && f.frais && f.frais[cle(nom)]) || null; }
  function fraisTxt(o){
    if (!o) return '';
    var b = [];
    if (o.dernier) b.push('Dernière course : ' + jourFr(o.dernier) + (o.dernierHippo ? ' à ' + o.dernierHippo : '') + (o.dernierPlace === 1 ? ' (1er)' : o.dernierPlace > 1 ? ' (' + o.dernierPlace + 'e)' : o.dernierPlace === 0 ? ' (non placé)' : ''));
    if (o.gains != null) b.push('Gains : ' + Number(o.gains).toLocaleString('fr-FR') + ' €');
    if (o.musique) b.push('Musique : ' + o.musique);
    if (o.prochain) b.push('Prochain départ : ' + jourFr(o.prochain) + (o.prochainHippo ? ' à ' + o.prochainHippo : ''));
    return b.join(' · ');
  }
  var MOT = { eleveur: "Le mot de l'éleveur", entraineur: "Le mot de l'entraîneur", ecurie: "Le mot de l'écurie", hippodrome: "Le mot de la société des courses", ecole: "Le mot de l'école", metier: "Le mot du professionnel" };
  function fiche(f){
    var ph = f.photos || [];
    var h = '<div class="fpro">';
    h += ph.length ? '<img class="photo-une" src="' + src(ph[0]) + '" alt="' + esc((f.legendes && f.legendes[ph[0]]) || '') + '">' + (f.legendes && f.legendes[ph[0]] ? '<p class="note2" style="margin:4px 0 0;text-align:center">' + esc(f.legendes[ph[0]]) + '</p>' : '') + (f.metier === 'photographe' && typeof ph[0] === 'number' ? '<div data-com-photo="photo_pro:' + ph[0] + '"></div>' : '') : '';
    h += '<div class="tete">' + (f.sousTitre ? '<div class="kick">' + esc(f.sousTitre) + '</div>' : '') +
         '<div class="nom">' + esc(f.nom) + '</div>' + (f.lieu ? '<div class="lieu">' + esc(f.lieu) + '</div>' : '') + '</div>';
    // fiches automatiques de l'annuaire (résultats officiels, victoires, places) — 05/12/2026
    var ann = Array.isArray(f.annuaire) ? f.annuaire : (f.annuaire ? [f.annuaire] : []);
    if (ann.length) h += '<p style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin:8px 0">' + ann.map(function(a){ var t = String(a).slice(0, 3); return '<a class="btn ghost" href="/pro.html?id=' + encodeURIComponent(a) + '">📊 ' + (t === 'ent' ? 'Ses résultats d\'entraîneur' : t === 'joc' ? 'Ses résultats de driver' : t === 'ele' ? 'Ses produits en course' : 'Ses résultats') + '</a>'; }).join('') + '</p>';
    if (f.enPreparation) h += '<div class="bloc"><p style="text-align:center;margin:0">🛠️ Fiche en cours de préparation — photos et présentation à venir.</p></div>';
    h += bloc('Présentation', f.presentation);
    h += bloc(MOT[f.type] || 'Le mot', f.mot);
    if (f.vedette) { var fv = fraisTxt(fraisDe(f, f.vedette)); h += '<div class="bloc vedette"><h3>Notre cheval vedette</h3><div class="cv">' + esc(f.vedette) + '</div>' + (fv ? '<p class="note2" style="text-align:center">' + esc(fv) + '</p>' : '') + (f.vedetteTexte ? paras(f.vedetteTexte) : '') + '</div>'; }
    if (f.tableau && f.tableau.rows && f.tableau.rows.length) h += '<div class="bloc"><h3>Nos chevaux <small class="note2">' + f.tableau.rows.length + '</small></h3>' + (f.frais ? '<p class="note2">Dernière course, gains, musique et prochain départ sont mis à jour automatiquement à chaque visite.</p>' : '') + (f.tableau.rows.length > 12 ? '<input type="search" class="tabch-q" placeholder="Chercher un cheval…" oninput="NTACT.filtrer(this)">' : '') + '<div class="tabch-wrap">' + tableau(f.tableau, 0, f.frais) + '</div></div>';
    if (f.chevaux) h += '<div class="bloc"><h3>' + (f.tableau && f.tableau.rows && f.tableau.rows.length ? 'Autres chevaux' : 'Nos chevaux') + '</h3><div class="puces">' + f.chevaux.split('\n').map(function(c){ c = c.trim(); if (!c) return ''; var t = fraisTxt(fraisDe(f, c)); return '<span>' + esc(c) + (t ? '<small style="display:block;font-weight:400">' + esc(t) + '</small>' : '') + '</span>'; }).join('') + '</div></div>';
    if (ph.length > 1) h += '<div class="bloc"><h3>Photos</h3><div class="galerie">' + ph.slice(1).map(function(id){ var lg = f.legendes && f.legendes[id]; return '<figure style="margin:0"><a href="' + src(id) + '" target="_blank" rel="noopener"' + (lg ? ' class="leg"' : '') + '><img src="' + src(id) + '" alt="' + esc(lg || '') + '" loading="lazy">' + (lg ? '<span>' + esc(lg) + '</span>' : '') + '</a>' + (f.metier === 'photographe' && typeof id === 'number' ? '<div data-com-photo="photo_pro:' + id + '"></div>' : '') + '</figure>'; }).join('') + '</div></div>';
    // Vidéos et photos envoyées directement depuis le téléphone, validées par Bruno (28/12/2026)
    if (f.medias && f.medias.length && window.NTMedia) {
      var aPhoto = f.medias.some(function(m){ return m.type === 'photo'; });
      var aVideo = f.medias.some(function(m){ return m.type !== 'photo'; });
      h += '<div class="bloc"><h3>' + (aPhoto && aVideo ? '🎬📷 Vidéos et photos' : aPhoto ? '📷 Photos' : '🎬 Vidéos') + '</h3>' +
        NTMedia.cartes(f.medias) +
        '<p class="note2">Hébergées chez l’hébergeur indiqué, publiées directement, signalables et retirables après contrôle au cas où. N-TURF ne les héberge pas.</p></div>';
    }
    h += bloc('Annonces', f.annonces);
    if (f.lien) h += '<div class="bloc"><h3>🛒 Ses photos à la vente</h3><p style="text-align:center"><a class="btn" href="' + esc(f.lien) + '" target="_blank" rel="noopener">Voir / acheter ses photos sur son site</a></p></div>';
    h += bloc('Contact', f.contact);
    return h + '</div>';
  }
  // Tableau des chevaux (collé depuis Excel par le pro ou par N-TURF).
  // Avec `frais` (fiche publique) : dernière course / gains / musique / prochain départ à jour —
  // la colonne du tableau Excel est remplacée si elle existe déjà, sinon elle est ajoutée à droite.
  function tableau(t, max, frais){
    var rows = max ? t.rows.slice(0, max) : t.rows;
    var cols = t.cols.slice(), ni = cols.findIndex(function(c){ return /nom|cheval/i.test(String(c || '')); }); if (ni < 0) ni = 0;
    var champs = frais ? [
      { titre: 'Dernière course', re: /derni|dern\.|last/i, val: function(o){ return o.dernier ? jourFr(o.dernier) + (o.dernierHippo ? ' · ' + o.dernierHippo : '') + (o.dernierPlace === 1 ? ' · 1er' : o.dernierPlace > 1 ? ' · ' + o.dernierPlace + 'e' : '') : ''; } },
      { titre: 'Gains', re: /gain/i, val: function(o){ return o.gains != null ? Number(o.gains).toLocaleString('fr-FR') + ' €' : ''; } },
      { titre: 'Musique', re: /musique|forme/i, val: function(o){ return o.musique || ''; } },
      { titre: 'Prochain départ', re: /prochain|engagement|à venir/i, val: function(o){ return o.prochain ? jourFr(o.prochain) + (o.prochainHippo ? ' · ' + o.prochainHippo : '') : ''; } }
    ] : [];
    champs.forEach(function(ch){ ch.i = cols.findIndex(function(c){ return ch.re.test(String(c || '')); }); if (ch.i < 0) { ch.i = cols.length; cols.push(ch.titre); } });
    // Largeurs proportionnées (25/12/2026, Bruno : sur ordinateur le tableau doit tenir
    // entièrement dans la carte, sans glisser sur le côté) — le texte long passe à la ligne.
    var poids = cols.map(function(c, i){
      var s = String(c || '');
      if (i === ni) return 15;
      if (/courses|résumé|resume|bilan/i.test(s)) return 27;
      if (/derni|dern\.|last/i.test(s)) return 17;
      if (/prochain|engagement|à venir/i.test(s)) return 14;
      if (/hiver|saison|statut/i.test(s)) return 12;
      if (/gain/i.test(s)) return 10;
      if (/musique|forme/i.test(s)) return 10;
      return 13;
    });
    var tot = poids.reduce(function(a, b){ return a + b; }, 0) || 1;
    return '<table class="tabch"><colgroup>' + poids.map(function(p){ return '<col style="width:' + (p * 100 / tot).toFixed(1) + '%">'; }).join('') + '</colgroup><thead><tr>' + cols.map(function(c){ return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function(r){
        var o = frais ? frais[cle(r[ni])] : null;
        return '<tr>' + cols.map(function(c, i){
          var ch = champs.find(function(x){ return x.i === i; });
          var v = ch && o ? ch.val(o) : (r[i] || '');
          // résumé figé du tableau (« … · dernière : 5e à … le 21/11 ») : on retire ce segment périmé,
          // la colonne « Dernière course » à jour le remplace (fiche Régis Le Vexier, 25/12/2026)
          if (o && o.dernier && !ch && typeof v === 'string') v = v.replace(/\s*[·•|-]\s*dernière\s*:.*$/i, '').replace(/^dernière\s*:.*$/i, '');
          return '<td data-l="' + esc(c) + '"' + (i === ni ? ' class="tabch-nom"' : '') + '>' + esc(v) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table>' +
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
