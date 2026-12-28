// Vitrine des pronostiqueurs (16/12/2026) : le dessin d'une fiche du jour, commun à la page Vitrine (lecture, en grand)
// et à la fiche du pronostiqueur (fiche-pronos.html). NTVF.html(d, {lecture}) → HTML ; NTVF.apres(racine, d) remplit les fiches des chevaux.
window.NTVF = (function(){
function E(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
function iso(k){ return new Date(Date.now() + k*86400000).toLocaleDateString('fr-CA', {timeZone:'Europe/Paris'}); }
function Fe(x){ return (Math.round(x * 100) / 100).toFixed(2).replace('.', ',') + ' €'; }
function Fn(x){ return (x > 0 ? '+' : x < 0 ? '−' : '') + Fe(Math.abs(x)); }
function cl(x){ return x > 0 ? 'pos' : x < 0 ? 'neg' : ''; }
function hm(ms){ return ms ? new Date(ms).toLocaleTimeString('fr-FR', {timeZone:'Europe/Paris', hour:'2-digit', minute:'2-digit'}).replace(':', 'h') : ''; }
function longue(j){ return new Date(j + 'T12:00:00Z').toLocaleDateString('fr-FR', {weekday:'long', day:'numeric', month:'long', year:'numeric', timeZone:'UTC'}); }
function quand(sq){ if (!sq) return ''; var d = new Date(sq.replace(' ', 'T') + 'Z'); return d.toLocaleDateString('fr-FR', {timeZone:'Europe/Paris', day:'2-digit', month:'2-digit'}) + ' à ' + d.toLocaleTimeString('fr-FR', {timeZone:'Europe/Paris', hour:'2-digit', minute:'2-digit'}).replace(':', 'h'); }
function frj(j){ return j ? j.slice(8, 10) + '/' + j.slice(5, 7) + '/' + j.slice(0, 4) : ''; }
// texte simple : les espaces insécables de l'éditeur ne doivent pas s'écrire « &nbsp; »
var CF = [0, '#d7263d', '#f08a24', '#e0b800', '#7cc142', '#1b8a3a'];
var DISC = { ATTELE: 'Attelé', MONTE: 'Monté', PLAT: 'Plat', HAIE: 'Haies', HAIES: 'Haies', STEEPLECHASE: 'Steeple-chase', STEEPLE_CHASE: 'Steeple-chase', CROSS: 'Cross', CROSS_COUNTRY: 'Cross' };
// nom d'hippodrome lisible : « VINCENNES » → « Paris-Vincennes », sinon chaque mot avec une capitale
function hipNom(h){ h = String(h || ''); if (/^VINCENNES$/i.test(h)) return 'Paris-Vincennes'; return h.toLowerCase().replace(/(^|[\s\-\/'])([a-zà-ÿ])/g, function(m, a, b){ return a + b.toUpperCase(); }); }
function txtSimple(t){ return E(t).replace(/&amp;nbsp;/g, ' ').replace(/\n/g, '<br>'); }
var TYPES = {BAR:'Barème de la course', TK:'Ticket', CDJ:'Cheval du jour', SGP:'Simple gagnant et placé', SG:'Simple gagnant', SP:'Simple placé', CG:'Couplé gagnant', CP:'Couplé placé', DQ:'2 sur 4', TR:'Trio', MU:'Multi', TI:'Tiercé', QU:'Quarté+', QN:'Quinté+', SEL:'Sélection', CO:'Couplé ordre', TO:'Trio ordre', RGP:'Report GP sur GP'};
var JLIB = { k: { GP: 'Simple gagnant-placé · 1 € gagnant + 1 € placé', G: 'Simple gagnant · 1 €', P: 'Simple placé · 1 €' }, r: { GP: 'GP sur GP · 4 combinaisons · 4,00 €', G: 'Gagnant sur gagnant · 1 combinaison · 1,00 €', P: 'Placé sur placé · 1 combinaison · 1,00 €', PsG: 'Placé sur gagnant · 1 combinaison · 1,00 €', GsP: 'Gagnant sur placé · 1 combinaison · 1,00 €' } };
var JCRT = { GP: 'GP sur GP', G: 'G sur G', P: 'P sur P', PsG: 'P sur G', GsP: 'G sur P' };
// la fiche du cheval sous le jeu ; un seul cheval joué : son commentaire devient le texte de la fiche (une seule case d'écriture)
// 17/12/2026 : barème de la course — le papier coloré (2 bases, 2 chances, 2 associés, outsiders, non cités en rouge)
var ROLES = [['Bases', '#1b8a3a', '#fff'], ['Chances', '#7cc142', '#173404'], ['Associés', '#e0b800', '#412402'], ['Outsiders de fond de rang', '#f08a24', '#4A1B0C'], ['Non cités', '#d7263d', '#fff']];
function roleDe(i){ return i < 0 ? 4 : i < 2 ? 0 : i < 4 ? 1 : i < 6 ? 2 : 3; }
function barHtml(ch, noms, np, arr){
  noms = noms || {}; np = np || []; arr = arr || [];
  var G = [[], [], [], [], []];
  ch.forEach(function(n, i){ G[roleDe(i)].push(n); });
  Object.keys(noms).map(Number).sort(function(a, b){ return a - b; }).forEach(function(n){ if (ch.indexOf(n) < 0 && np.indexOf(n) < 0) G[4].push(n); });
  var COURT = ['Bases', 'Chances', 'Associés', 'Outsiders', 'Non cités'];
  var h = '<div class="bar">';
  G.forEach(function(L, g){ if (!L.length) return;
    h += '<span class="barg"><span class="barl" style="color:' + ROLES[g][1] + '">' + COURT[g] + '</span>' + L.map(function(n){ var a = arr.indexOf(n), pl = a >= 0 && a < 4;
      return '<b class="barh' + (g === 4 ? ' non' : '') + (pl ? ' arr' : '') + '" title="' + E(noms[n] || '') + '" style="--bc:' + ROLES[g][1] + ';--bt:' + ROLES[g][2] + '">' + n + (pl ? '<i>' + (a + 1) + '</i>' : '') + '</b>'; }).join('') + '</span>'; });
  return h + '</div>';
}
function zone(p, s){
  var un = s.ch.length === 1 && s.txt, riche = un && /<[a-z]/i.test(s.txt);
  return '<div class="fc-zone" data-k="' + p.r + '-' + p.c + '" data-n="' + s.ch.join(',') + '"' + (un ? ' data-com="' + E(riche ? s.txt : txtSimple(s.txt)) + '" data-comh="1"' : '') + '></div>';
}

// Vidéos extérieures validées (28/12/2026) : image de couverture en préface,
// lecture seulement au clic, rien n'est hébergé par N-TURF.
function videosHtml(d, moi){
  var L = d.videos || [];
  var attente = moi ? (d.mesVideos || []).filter(function(v){ return v.statut === 'attente'; }).length : 0;
  if (!L.length && !attente) return '';
  var h = '<section class="fvideos" aria-label="Vidéos du pronostiqueur"><h2>🎬 ' + (L.length > 1 ? 'Ses vidéos' : 'Sa vidéo') + '</h2>';
  if (attente) h += '<p class="fvatt">⏳ ' + attente + ' vidéo' + (attente > 1 ? 's' : '') + ' en attente de validation par Bruno. <a href="#video">Voir mes vidéos</a></p>';
  h += '<div class="fvgrid">' + L.map(function(v){
    var jour = v.categorie === 'presentation' ? 'Présentation' : 'Vidéo du ' + frj(v.jour);
    return '<article class="fvcard' + (v.plateforme === 'tiktok' ? ' vertical' : '') + '">' +
      '<button type="button" class="fvcover" data-fvembed="' + E(v.embedUrl) + '" data-fvplateforme="' + E(v.plateforme) + '" aria-label="Lire la vidéo : ' + E(v.titre) + '">' +
      (v.couverture ? '<img src="' + E(v.couverture) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="fvfond">🎬</span>') +
      '<span class="fvplay" aria-hidden="true">▶</span><span class="fvplat">' + E(v.plateformeNom) + '</span></button>' +
      '<div class="fvtxt"><small>' + E(jour) + '</small><h3>' + E(v.titre) + '</h3>' +
      (v.description ? '<p>' + E(v.description) + '</p>' : '') +
      '<a href="' + E(v.url) + '" target="_blank" rel="noopener noreferrer">Ouvrir sur ' + E(v.plateformeNom) + ' ↗</a></div></article>';
  }).join('') + '</div><p class="fvnote">Vidéo hébergée chez la plateforme indiquée, affichée ici après validation. N-TURF ne l’héberge pas.</p></section>';
  return h;
}
function brancherVideos(root){
  root.querySelectorAll('[data-fvembed]').forEach(function(b){
    b.onclick = function(){
      var src = b.getAttribute('data-fvembed'), plat = b.getAttribute('data-fvplateforme');
      if (plat === 'youtube' || plat === 'vimeo') src += (src.indexOf('?') >= 0 ? '&' : '?') + 'autoplay=1';
      if (plat === 'dailymotion') src += '?autoplay=1';
      var f = document.createElement('iframe');
      f.className = 'fvframe'; f.src = src; f.title = b.getAttribute('aria-label') || 'Vidéo';
      f.loading = 'lazy'; f.referrerPolicy = 'strict-origin-when-cross-origin';
      f.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      f.allowFullscreen = true;
      b.replaceWith(f);
    };
  });
}

function statsJeux(s){
  if (!s || !s.familles || !s.familles.length) return '<div class="fstats"><b>📊 Statistiques par jeu</b><p class="note2" style="margin:4px 0 0">Pas encore de course calculée.</p></div>';
  var t = s.total;
  return '<div class="fstats"><b>📊 Statistiques réelles par jeu</b><small>' + t.courses + ' course' + (t.courses > 1 ? 's' : '') + ' calculée' + (t.courses > 1 ? 's' : '') + (t.du ? ', du ' + frj(t.du) + ' au ' + frj(t.au) : '') + ' · vrais rapports PMU</small>' +
    '<table class="st"><tr><th>Jeu</th><th>Courses</th><th>Gagnantes</th><th>Mise</th><th>Gains</th><th>Net</th></tr>' +
    s.familles.map(function(x){ return '<tr><td><b>' + E(x.nom) + '</b><small>' + frj(x.du) + (x.au !== x.du ? ' → ' + frj(x.au) : '') + '</small></td><td>' + x.courses + '</td><td>' + x.gagnantes + '</td><td>' + Fe(x.mise) + '</td><td>' + Fe(x.gains) + '</td><td><b class="' + cl(x.net) + '">' + Fn(x.net) + '</b></td></tr>'; }).join('') +
    '<tr class="tot"><td><b>Total</b></td><td>' + t.courses + '</td><td></td><td>' + Fe(t.mise) + '</td><td>' + Fe(t.gains) + '</td><td><b class="' + cl(t.net) + '">' + Fn(t.net) + '</b></td></tr></table>' +
    '<p class="note2" style="margin:4px 0 0">Simples, couplés, 2 sur 4, trio, multi : 1 € par pari. Tiercé, Quarté+, Quinté+ : en combiné au tarif de base (1 €, 1,50 €, 2 € la combinaison).</p></div>';
}
// bandeau des résultats du jour (jeux, gagnants, misé, net), comme le compte de La Balançoire
function jourBand(d){
  var jeux = 0, gag = 0, mise = 0, gains = 0, fait = 0;
  (d.pubs || []).forEach(function(p){ (p.sels || []).forEach(function(s, i){ if (s.t === 'BAR') return; jeux++; var x = p.detail && p.detail[i]; if (x && x.mise != null) { fait++; mise += x.mise || 0; gains += x.gains || 0; if ((x.gains || 0) > 0) gag++; } }); });
  if (!jeux) return '';
  var n = Math.round((gains - mise) * 100) / 100;
  return '<div class="fjb"><div><small>Jeux</small><b>' + jeux + '</b></div><div><small>Gagnants</small><b>' + (fait ? gag : '–') + '</b></div><div><small>Misé</small><b>' + (fait ? Fe(mise) : '–') + '</b></div><div><small>Net</small><b class="' + (fait ? cl(n) : '') + '">' + (fait ? Fn(n) : '–') + '</b></div></div>';
}
// navigation : une seule course à l'écran (la prochaine à courir, sinon la première)
function nav(root, d){
  var B = root.querySelectorAll('.fpub[data-cx]'); if (B.length < 2) return;
  function voir(i){
    var p = root.querySelector('.fpub[data-cx="' + i + '"]'); if (!p) return;
    B.forEach(function(x){ x.hidden = x !== p; });
    var hb = root.querySelector('[data-fc="' + i + '"]'), hk = hb ? hb.getAttribute('data-fh2') : '0';
    root.querySelectorAll('[data-fh]').forEach(function(b){ b.classList.toggle('on', b.getAttribute('data-fh') === hk); });
    root.querySelectorAll('.fnc [data-fc]').forEach(function(b){ b.hidden = b.getAttribute('data-fh2') !== hk; b.classList.toggle('on', b.getAttribute('data-fc') === String(i)); });
    root.querySelectorAll('.frub').forEach(function(r){ r.hidden = true; });
  }
  root.querySelectorAll('[data-fc]').forEach(function(b){ b.onclick = function(){ voir(b.getAttribute('data-fc')); var n = root.querySelector('.fnav'); if (n && n.getBoundingClientRect().top < 0) n.scrollIntoView({block:'start'}); }; });
  root.querySelectorAll('[data-fh]').forEach(function(b){ b.onclick = function(){ var f = root.querySelector('.fnc [data-fh2="' + b.getAttribute('data-fh') + '"]:not(.couru)') || root.querySelector('.fnc [data-fh2="' + b.getAttribute('data-fh') + '"]'); if (f) voir(f.getAttribute('data-fc')); }; });
  var prem = root.querySelector('.fnc [data-fc]:not(.couru)') || root.querySelector('.fnc [data-fc]');
  voir(prem ? prem.getAttribute('data-fc') : '0');
}
function bil(b){ return b && b.mise ? 'mise ' + Fe(b.mise) + ' · net <b class="' + cl(b.net) + '">' + Fn(b.net) + '</b>' : 'pas encore de résultat'; }
function html(d, o){
  o = o || {}; var moi = d.moi && !o.lecture, sp = d.specialites || [];
  var th = d.theme || {}, h = '<div class="fe th-' + (th.c || 'bleu') + ' cad-' + (th.e || 'simple') + ' fond-' + (th.f || 'blanc') + '"><div class="feh"><small>VITRINE DES PRONOSTIQUEURS · LA FICHE DE</small><h1>' + E(d.pseudo) + '</h1>' +
    '<div id="dvz"><div class="dv">' + E(d.devise || (moi ? 'Présente-toi en quelques mots (facultatif)' : '')) + '</div>' +
    (sp.length ? '<div class="spe2">Spécialités déclarées : ' + sp.map(E).join(' · ') + '</div>' : (moi ? '<div class="spe2">Spécialités : aucune déclarée</div>' : '')) +
    (moi ? '<a href="#" id="dvEd" style="color:#F0B429;font-size:13px">✎ Modifier ma présentation, mes spécialités et les couleurs de ma fiche</a>' : '') + '</div>' +
    '<div class="dv" style="font-style:normal;color:#fff">' + longue(d.jour) + '</div>' +
    (moi ? '<span style="display:inline-flex;flex-wrap:wrap;gap:8px;margin-top:8px"><button type="button" class="btn" id="opPub" style="background:#F0B429;color:#0D1E3D;border-color:#F0B429">+ Ajouter un prono</button><button type="button" class="btn" id="opVideo" style="background:#fff;color:#0D1E3D;border-color:#fff">🎬 Ajouter une vidéo</button></span>' : '') +
    (o.lecture ? '<a href="/fiche-pronos.html?p=' + encodeURIComponent(d.pseudo) + '" style="display:inline-block;margin-top:6px;color:#F0B429;font-size:13px">Sa fiche complète, son historique et ses statistiques ›</a>' : '') + '</div>' +
    jourBand(d) + '<div class="fbil"><span>Mois : ' + bil(d.mois) + '</span><span>Depuis le début : ' + bil(d.tout) + '</span><a href="#hist">Historique ›</a></div>' + videosHtml(d, moi);
  var J = [[-1,'Hier'],[0,'Aujourd\'hui'],[1,'Demain']];
  if (!o.lecture) h += '<div class="pills" style="padding:8px 14px 0">' + J.map(function(x){ var j = iso(x[0]); return '<button type="button" class="pill' + (j === d.jour ? ' on' : '') + '" data-jr="' + j + '">' + x[1] + '</button>'; }).join('') + '</div>';
  if (!d.pubs.length && !d.mot && !(d.videos || []).length) h += '<div class="fpub"><p class="empty" style="margin:0">' + (moi ? 'Tu n\'as rien publié ce jour-là.' : 'Pas de publication ce jour-là.') + (!o.lecture && (d.historique || []).length ? ' Tes anciennes parutions sont dans l\'historique replié plus bas, à ouvrir au choix.' : '') + '</p></div>';
  // 05/12/2026 : comme les Repérés de Fanny et le Ticket de Bruno — une rubrique par hippodrome, courses dans l'ordre des départs
  // 18/12/2026 (maquette validée par Bruno) : un « mini-site » — réunions en boutons, courses en raccourcis, une course à l'écran
  var PS = d.pubs.slice().sort(function(a, b){ return (a.r || 99) - (b.r || 99) || (a.heure || 0) - (b.heure || 0) || a.c - b.c; }), HIPS = [];
  PS.forEach(function(p){ if (HIPS.indexOf(p.hippo) < 0) HIPS.push(p.hippo); });
  if (PS.length > 1) h += '<div class="fnav"><div class="fnh">' + HIPS.map(function(x, k){ var n = PS.filter(function(p){ return p.hippo === x; }).length; return '<button type="button" data-fh="' + k + '">' + E(hipNom(x)) + ' · ' + n + '</button>'; }).join('') + '</div><div class="fnc">' +
    PS.map(function(p, i){ var q = p.sels.some(function(s){ return s.t === 'QN'; }); return '<button type="button" data-fc="' + i + '" data-fh2="' + HIPS.indexOf(p.hippo) + '"' + (p.arrivee && p.arrivee.length ? ' class="couru"' : '') + '>C' + p.c + (q ? ' Quinté+' : '') + (p.arrivee && p.arrivee.length ? ' ✓' : '') + '</button>'; }).join('') + '</div></div>';
  var hipPrec = null, MOT = d.mot, motH = MOT ? '<div class="fmot">' + (moi && d.jour >= iso(0) ? '<div class="apbar"><button type="button" class="apb" data-motm="1">✏ Corriger</button><button type="button" class="apb x" data-motx="1">✕ Retirer</button></div>' : '') + '<h3>' + E(MOT.titre || 'Le mot du jour') + '</h3>' + (/<[a-z]/i.test(MOT.texte) ? '<div class="txr">' + MOT.texte + '</div>' : '<div class="txr">' + txtSimple(MOT.texte) + '</div>') + '</div>' : '';
  var motPlace = MOT && MOT.reunion && d.pubs.some(function(p){ return p.r === MOT.reunion; });
  if (motH && !motPlace) h += motH;
  PS.forEach(function(p, ix){
    if (p.hippo !== hipPrec) { hipPrec = p.hippo; h += '<div class="frub">' + (p.pays && p.pays !== 'FR' && window.NT_DRAP ? NT_DRAP(p.pays) + ' ' : '') + E(p.hippo || '') + '</div>'; if (motPlace && MOT.reunion === p.r) { h += motH; motPlace = false; } }
    var cites = {}; p.sels.forEach(function(s){ s.ch.forEach(function(n){ cites[n] = 1; }); });
    var quinte = p.sels.some(function(s){ return s.t === 'QN'; });
    // 17/12/2026 : en-tête de course au centre — réunion, course, prix et discipline en gras
    h += '<div class="fpub" data-cx="' + ix + '"><div class="fcrs"><b>' + E(hipNom(p.hippo)) + ' · C' + p.c + '</b>' + (p.heure ? ' · ' + hm(p.heure) : '') + (p.libelle ? ' · <b>' + E(p.libelle) + '</b>' : '') +
      (p.discipline ? ' · <b>' + E(DISC[p.discipline] || p.discipline) + '</b>' + (p.distance ? ' ' + E(String(p.distance).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')) + ' m' : '') : '') +
      (p.partants ? ' · <span>' + p.partants + ' partants</span>' : '') + '</div>';
    p.sels.forEach(function(s, i){
      var det = p.detail && p.detail[i], nomH = function(n, nm){ return n + ' ' + (window.lienCheval ? lienCheval(nm || '') : E(nm || '')); };
      h += '<div class="fsel">';
      if (moi && p.ouvert) h += '<div class="apbar"><button type="button" class="apb" data-ed="' + p.r + '-' + p.c + '-' + i + '">✏ Corriger</button><button type="button" class="apb x" data-rt="' + p.id + '-' + i + '">✕ Retirer</button></div>';
      if (s.t === 'RGP') {
        h += '<div class="rpl">🔁 Le report</div><div class="pari">' + JLIB.r[s.j || 'GP'] + '</div>' +
          '<div class="rep2"><div class="rp"><div class="rph">Course ' + p.c + (p.heure ? ' · ' + hm(p.heure) : '') + '</div><div class="fch" style="text-align:center">' + nomH(s.ch[0], p.noms[s.ch[0]]) + '</div><div class="fc-zone" data-k="' + p.r + '-' + p.c + '" data-n="' + s.ch[0] + '"></div></div>' +
          '<div class="rpm"><span>🔁</span><b>Report</b><b>' + JCRT[s.j || 'GP'] + '</b><span class="fl">→</span></div>' +
          '<div class="rp"><div class="rph">Course ' + s.c2 + (s.heure2 ? ' · ' + hm(s.heure2) : '') + (s.libelle2 ? '<small>' + E(s.libelle2) + '</small>' : '') + '</div><div class="fch" style="text-align:center">' + nomH(s.n2, s.nom2) + (s.np2 ? ' (non partant)' : '') + '</div><div class="fc-zone" data-k="' + p.r + '-' + s.c2 + '" data-n="' + s.n2 + '"></div></div></div>';
      } else {
        if (s.t === 'TK') { var tk = s.tk, nbT = NTT.combinaisons(tk, p.partants || 0);
          h += '<div class="pari">' + E(tk.pari) + ' · ' + E(NTT.FORMULES[tk.formule] || '') + '</div><div class="fch" style="text-align:center">' + E(NTT.vue(tk).join(tk.formule === 'libre' ? ' / ' : ' - ')) + '</div>' +
            ((tk.formule === 'reduit' || tk.formule === 'positions') && (tk.associes || []).length ? '<div class="fch xas" style="text-align:center">Associés : ' + E(tk.associes.join(' - ')) + '</div>' : '') +
            '<div class="nm" style="text-align:center">' + (nbT ? nbT + ' combinaison' + (nbT > 1 ? 's' : '') + ' × ' + Fe(tk.mise) + ' = ' + Fe(nbT * tk.mise) : '') + '</div>' +
            '<div class="nm" style="text-align:center">' + s.ch.map(function(n){ return nomH(n, p.noms[n]) + (p.np.indexOf(n) >= 0 ? ' (non partant)' : ''); }).join(' · ') + '</div>';
          if (p.r < 1000) h += zone(p, s); 
        } else if (s.t === 'BAR') {
          h += '<div class="pari">🎨 Barème de la course</div>' + barHtml(s.ch, p.noms, p.np, p.arrivee);
        } else {
        h += '<div class="pari">' + (s.t === 'CDJ' ? '⭐ Cheval du jour · ' + JLIB.k[s.j || 'GP'] : E(TYPES[s.t] || s.t)) + '</div><div class="fch" style="text-align:center">' + s.ch.join(' – ') + '</div>' +
          '<div class="nm" style="text-align:center">' + s.ch.map(function(n){ return nomH(n, p.noms[n]) + (p.np.indexOf(n) >= 0 ? ' (non partant)' : ''); }).join(' · ') + '</div>';
        if (p.r < 1000) h += zone(p, s);
        }
      }
      if (s.conf) h += '<div class="cfx"><span class="cfp" style="--cf:' + CF[s.conf] + '">Confiance ' + s.conf + '/5</span></div>';
      if (s.txt && !(p.r < 1000 && s.t !== 'RGP' && s.ch.length === 1)) h += /<[a-z]/i.test(s.txt) ? '<div class="txr">' + s.txt + '</div>' : '<div class="tx2">' + txtSimple(s.txt) + '</div>';
      if (det) {
        if (det.txt != null && det.mise == null) h += '<div class="res">' + (det.ok ? '✅ ' : '') + E(det.txt) + '</div>';
        else {
          if (det.txt) h += '<div class="res">' + (det.ok ? '✅ ' : '') + E(det.txt) + '</div>'; var n = Math.round((det.gains - det.mise) * 100) / 100; h += '<div class="res">' + (det.mise ? 'Mise ' + Fe(det.mise) + ' · retour ' + Fe(det.gains) + ' · net <b class="' + cl(n) + '">' + Fn(n) + '</b>' : 'Non partant : remboursé') + '</div>';  if (det.lignes && det.lignes.length) h += '<div class="nm">' + det.lignes.map(E).join(' · ') + '</div>'; }
      }
      h += '</div>';
    });
    if (p.analyse) h += /<[a-z]/i.test(p.analyse) ? '<div class="ana txr" style="white-space:normal">' + p.analyse + '</div>' : '<div class="ana">' + txtSimple(p.analyse) + '</div>';
    if (p.arrivee.length) {
      var A = p.arrivee.slice(0, quinte ? 5 : 4);
      h += '<p class="farr">Arrivée : ' + A.map(function(n){ return cites[n] ? '<b class="hit">' + n + '</b>' : n; }).join(' - ') + (p.statut === 'attente' ? ' <span class="note2">· résultat en attente des rapports définitifs ' + (p.pays && p.pays !== 'FR' ? 'ATG' : 'PMU') + '</span>' : '') + '</p>';
      if (p.statut === 'calcule' && p.mise) { var nn = Math.round((p.gains - p.mise) * 100) / 100; h += '<p class="farr">Bilan de la course : mise ' + Fe(p.mise) + ' · net <b class="' + cl(nn) + '">' + Fn(nn) + '</b></p>'; }
    }
    h += '<div class="meta">Publié le ' + quand(p.publie) + (p.maj && p.maj !== p.publie ? ' · modifié le ' + quand(p.maj) : '');
    if (!o.lecture && !(moi && p.ouvert) && d.modo) h += ' · <a href="#" data-sup="' + p.id + '" style="color:#b3121f">Retirer (modération)</a>';
    h += '</div>';
    if (PS.length > 1) h += '<div class="fpn">' + (ix > 0 ? '<button type="button" data-fc="' + (ix - 1) + '">‹ C' + PS[ix - 1].c + (PS[ix - 1].hippo !== p.hippo ? ' ' + E(hipNom(PS[ix - 1].hippo)) : '') + '</button>' : '<span></span>') + (ix < PS.length - 1 ? '<button type="button" class="nx" data-fc="' + (ix + 1) + '">C' + PS[ix + 1].c + (PS[ix + 1].hippo !== p.hippo ? ' ' + E(hipNom(PS[ix + 1].hippo)) : '') + ' ›</button>' : '<span></span>') + '</div>';
    h += '</div>';
  });
  h += '<div class="fc-reste" style="padding:0 14px"></div>' + statsJeux(d.stats) + '</div>';
  return h;
}
function apres(root, d){ try { brancherVideos(root); } catch (e) {} try { nav(root, d); } catch (e) {} if (window.NTFC) return NTFC.remplir(root, { pseudo: d.pseudo, jour: d.jour, classeRub: 'frub', seul: true }); }
return { html: html, apres: apres, barHtml: barHtml, TYPES: TYPES, JLIB: JLIB, JCRT: JCRT, txtSimple: txtSimple };
})();
