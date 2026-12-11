// Fiche cheval commune (11/12/2026) — même modèle partout : Ticket de Bruno, Hippodrome, Repérés de Fanny, Vitrine.
// Haut de fiche rempli par le programme PMU ; statut, commentaire, Pour et Contre écrits (ou non) par le pronostiqueur.
(function(){
  var CSS = '' +
    '.fxg{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px;margin:8px 0 10px}' +
    '.fxc{background:#fff;border:1.5px solid #C3D0E6;border-radius:14px;overflow:hidden;color:#0D1E3D;font-family:Barlow,Arial,sans-serif;text-align:left}' +
    '.fxc .fxh{background:#F3F6FC;border-bottom:1px solid #C3D0E6;padding:9px 12px;display:flex;gap:10px;align-items:center}' +
    '.fxc .fxn{width:44px;height:44px;flex:none;box-sizing:border-box;border-radius:50%;background:#fff;border:1.5px solid #1E5BB5;color:#1E5BB5;font:800 22px/41px Barlow,Arial,sans-serif;text-align:center}' +
    '.fxc .fxm{flex:1;min-width:0}.fxc .fxnom{font:800 18px/1.15 Barlow,Arial,sans-serif;text-transform:uppercase}.fxc .fxnom a{color:#0D1E3D}' +
    '.fxc .fxs{font-size:13px;color:#3B5078;line-height:1.3}' +
    '.fxc .fxb{flex:none;color:#fff;border-radius:14px;padding:3px 9px;font:800 12px Barlow,Arial,sans-serif;letter-spacing:.03em}' +
    '.fxc .fxcas{width:30px;height:30px;flex:none;object-fit:contain}' +
    '.fxc .fxd{padding:9px 12px;display:flex;flex-direction:column;gap:8px}' +
    '.fxc .fxi{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 10px;font-size:13px;color:#3B5078}.fxc .fxi b{color:#0D1E3D;font-weight:700}' +
    '.fxc .fxmu{display:flex;gap:4px;flex-wrap:wrap}.fxc .fxmu span{color:#fff;border-radius:11px;padding:0 8px;font:700 13px/20px Barlow,Arial,sans-serif;background:#7586A3}' +
    '.fxc .fxmu .t{background:#1E5BB5}.fxc .fxmu .e{background:#B4530A}' +
    '.fxc .fxcom{margin:0;font-size:15px;line-height:1.45}.fxc .fxcom ul,.fxc .fxpc ul{margin:2px 0;padding-left:18px}' +
    '.fxc .fxpc{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}' +
    '.fxc .fxpc div{border-radius:10px;padding:7px 9px;font-size:13px;line-height:1.45}.fxc .fxp{background:#EAF6EF}.fxc .fxo{background:#FDF0E6}' +
    '.fxc .fxpc b.l{display:block;font-size:12px;letter-spacing:.05em}.fxc .fxp b.l{color:#1E8A4C}.fxc .fxo b.l{color:#B4530A}' +
    '.fxc.np{opacity:.6}.fxc .fxa{font-size:13px}.fc-t{font:700 14px Barlow,Arial,sans-serif;color:#1E5BB5;margin:10px 0 0}' +
    '@media(max-width:420px){.fxc .fxi{grid-template-columns:1fr}}';
  var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

  var E = function(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  var STATUT = { base: ['BASE', '#1E5BB5'], chance: ['CHANCE', '#2470D4'], outsider: ['OUTSIDER', '#B4530A'], ecarte: ['ÉCARTÉ', '#7586A3'] };
  var eur = function(v){ return v == null ? '' : String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' €'; };
  function musique(m){
    var s = String(m || '').replace(/\(\d+\)/g, ''), out = [], re = /(\d+|[DATR])([a-z])/gi, x;
    while ((x = re.exec(s)) && out.length < 6) {
      var p = x[1].toUpperCase(), cl = /^[DATR]$/.test(p) ? 'e' : (+p >= 1 && +p <= 3 ? 't' : '');
      out.push('<span' + (cl ? ' class="' + cl + '"' : '') + '>' + E(x[1] + x[2]) + '</span>');
    }
    return out.length ? '<div class="fxmu">' + out.join('') + '</div>' : '';
  }
  // i : infos PMU du cheval (peut manquer) · f : fiche écrite (peut manquer) · galop : jockey au lieu de driver
  var COUL = '#1E5BB5';
  function carte(n, i, f, galop, coul){
    i = i || {}; f = f || {}; var COUL0 = COUL; if (coul) COUL = coul;
    try {
    var S = STATUT[f.statut], nom = i.nom || f.nom || ('N° ' + n);
    var sous = [i.sexe && (i.sexe + (i.age ? ' ' + i.age + ' ans' : '')), i.monte && ((galop ? 'Jockey' : 'Driver') + ' : ' + i.monte)].filter(Boolean).join(' · ');
    var inf = [];
    if (i.entr) inf.push('Entraîneur : <b>' + E(i.entr) + '</b>');
    if (i.prop) inf.push('Propriétaire : <b>' + E(i.prop) + '</b>');
    if (i.gains != null) inf.push('Gains : <b>' + eur(i.gains) + '</b>');
    if (i.rec || i.nc) inf.push((i.rec ? 'Record : <b>' + E(i.rec) + '</b>' + (i.nc ? ' · ' : '') : '') + (i.nc ? '<b>' + i.nc + '</b> c. (' + i.nv + ' v · ' + i.np2 + ' pl)' : ''));
    var h = '<div class="fxc' + (i.nonp ? ' np' : '') + '"><div class="fxh"><div class="fxn" style="border-color:' + (S ? S[1] : COUL) + ';color:' + (S ? S[1] : COUL) + '">' + n + '</div>' +
      (i.casaque ? '<img class="fxcas" src="' + E(i.casaque) + '" alt="" loading="lazy">' : '') +
      '<div class="fxm"><div class="fxnom">' + (window.lienCheval && i.nom ? lienCheval(i.nom) : E(nom)) + '</div>' + (sous ? '<div class="fxs">' + E(sous) + '</div>' : '') + '</div>' +
      (i.nonp ? '<span class="fxb" style="background:#7586A3">NON PARTANT</span>' : S ? '<span class="fxb" style="background:' + S[1] + '">' + S[0] + '</span>' : '') + '</div><div class="fxd">' +
      (inf.length ? '<div class="fxi">' + inf.map(function(x){ return '<span>' + x + '</span>'; }).join('') + '</div>' : '') + musique(i.mus) +
      (f.com ? '<div class="fxcom">' + f.com + '</div>' : '') +
      (f.pour || f.contre ? '<div class="fxpc"><div class="fxp"><b class="l">POUR</b>' + (f.pour || '–') + '</div><div class="fxo"><b class="l">CONTRE</b>' + (f.contre || '–') + '</div></div>' : '') +
      '</div></div>';
    return h;
    } finally { COUL = COUL0; }
  }
  function grille(k, nums, D, coul){
    var I = (D.infos || {})[k] || {}, P = I.partants || {}, F = {};
    (D.fiches || []).forEach(function(f){ if (f.r + '-' + f.c === k) F[f.n] = f; });
    var L = []; nums.concat(Object.keys(F).map(Number)).forEach(function(n){ if (n > 0 && L.indexOf(n) < 0) L.push(n); });
    if (!L.length) return '';
    return '<div class="fxg">' + L.map(function(n){ return carte(n, P[n], F[n], I.galop, coul); }).join('') + '</div>';
  }
  var hm = function(t){ if (!t) return ''; var d = new Date(t); return d.toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit', timeZone:'Europe/Paris'}).replace(':', 'h'); };
  // Remplit les zones <div class="fc-zone" data-k="R-C" data-n="1,5,8"> d'une page ; les fiches écrites sur une course
  // sans zone vont dans <div class="fc-reste">, une rubrique par hippodrome.
  // o : { qui: 'td:bruno' | 'fanny' | …, pseudo: 'X' (Vitrine), jour: 'AAAA-MM-JJ' }
  function remplir(root, o){
    if (!root || !o || !o.jour || !(o.qui || o.pseudo)) return Promise.resolve();
    var Z = [].slice.call(root.querySelectorAll('.fc-zone')), ks = [];
    Z.forEach(function(z){ var k = z.getAttribute('data-k'); if (k && ks.indexOf(k) < 0) ks.push(k); });
    var url = '/api/fc?jour=' + o.jour + (o.pseudo ? '&pseudo=' + encodeURIComponent(o.pseudo) : '&qui=' + encodeURIComponent(o.qui)) + (ks.length ? '&courses=' + ks.join(',') : '');
    return fetch(url, {credentials:'same-origin'}).then(function(r){ return r.json(); }).then(function(D){
      if (!D || !D.fiches) return;
      Z.forEach(function(z){
        var nums = String(z.getAttribute('data-n') || '').split(',').map(Number).filter(function(n){ return n > 0; });
        z.innerHTML = grille(z.getAttribute('data-k'), nums, D, o.couleur);
      });
      var R = root.querySelector('.fc-reste'); if (!R) return;
      var reste = {}, ordre = [];
      D.fiches.forEach(function(f){ var k = f.r + '-' + f.c; if (ks.indexOf(k) >= 0 || reste[k]) return; reste[k] = 1; ordre.push({ k: k, r: f.r, c: f.c }); });
      if (!ordre.length) { R.innerHTML = ''; return; }
      ordre.sort(function(a, b){ return a.r - b.r || ((D.infos[a.k] || {}).heure || 0) - ((D.infos[b.k] || {}).heure || 0); });
      var h = '', hip = null;
      ordre.forEach(function(x){
        var I = D.infos[x.k] || {}, H = I.hippo || ('R' + x.r);
        if (H !== hip) { hip = H; h += '<div class="' + (o.classeRub || 'rub') + '">' + E(H) + '</div>'; }
        h += '<div class="fc-t">C' + x.c + (I.heure ? ' · ' + hm(I.heure) : '') + (I.libelle ? ' — ' + E(I.libelle) : '') + '</div>' + grille(x.k, [], D, o.couleur);
      });
      R.innerHTML = h;
    }).catch(function(){});
  }
  window.NTFC = { carte: carte, remplir: remplir, STATUT: STATUT, grille: grille };
})();
