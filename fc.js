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
    '.fxc{display:flex;flex-direction:column}.fxc .fxd{flex:1}.fxg{align-items:stretch}' +
    '.fxc .fxt{display:flex;flex-direction:column;gap:8px}.fxc .fxt.cut{max-height:200px;overflow:hidden;position:relative}.fxc .fxt.cut:after{content:"";position:absolute;left:0;right:0;bottom:0;height:46px;background:linear-gradient(rgba(255,255,255,0),#fff)}' +
    '.fxc.ouv .fxt.cut{max-height:none}.fxc.ouv .fxt.cut:after{display:none}' +
    '#fxLoupe{position:fixed;inset:0;z-index:9999;background:rgba(13,30,61,.55);display:flex;align-items:flex-start;justify-content:center;padding:4vh 10px;overflow:auto}' +
    '#fxLoupe .fxbox{position:relative;width:100%;max-width:720px;padding-top:52px}#fxLoupe .fxc{font-size:17px}#fxLoupe .fxc .fxcom{font-size:18px;line-height:1.55}#fxLoupe .fxc .fxpc div,#fxLoupe .fxc .fxi{font-size:15px}#fxLoupe .fxc .fxnom{font-size:24px}' +
    '#fxLoupe .fxferme{position:absolute;top:0;right:0;z-index:2;width:44px;height:44px;border-radius:50%;border:1.5px solid #1E5BB5;background:#fff;color:#1E5BB5;font:800 20px Barlow,Arial,sans-serif;cursor:pointer}' +
    '.fxc .fxlire{display:inline-flex;align-items:center;gap:5px;align-self:center;margin-top:auto;border:1.5px solid #1E5BB5;background:#fff;color:#1E5BB5;border-radius:16px;padding:5px 14px;font:700 13px Barlow,Arial,sans-serif;cursor:pointer;min-height:34px}' +
    '.fxc.np{opacity:.6}.fxc .fxa{font-size:13px}.fc-t{font:700 14px Barlow,Arial,sans-serif;color:#1E5BB5;margin:10px 0 0}' +
    '@media(max-width:420px){.fxc .fxi{grid-template-columns:1fr}}';
  var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

  var E = function(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  // couleur du statut : encadré, bandeau du haut, rond du numéro et étiquette (11/12/2026 : repérable d'un coup d'œil)
  var STATUT = { base: ['BASE', '#1E5BB5', '#E3ECFA'], chance: ['CHANCE', '#1E8A4C', '#E6F4EC'], outsider: ['OUTSIDER', '#C2620F', '#FCEBDD'], ecarte: ['ÉCARTÉ', '#7586A3', '#EEF0F4'] };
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
  // texte assez long pour dépasser la hauteur commune des fiches
  function long(f){ return String((f.com || '') + (f.pour || '') + (f.contre || '')).replace(/<[^>]+>/g, '').length > 200; }
  // la loupe : la fiche s'ouvre en grand par-dessus la page (fermer : la croix, à côté, ou Échap)
  function fermer(){ var v = document.getElementById('fxLoupe'); if (v) v.remove(); document.body.style.overflow = ''; }
  document.addEventListener('click', function(e){
    if (e.target.id === 'fxLoupe' || (e.target.closest && e.target.closest('.fxferme'))) { fermer(); return; }
    var b = e.target.closest && e.target.closest('.fxlire'); if (!b) return;
    var c = b.closest('.fxc').cloneNode(true); c.classList.add('ouv'); var x = c.querySelector('.fxlire'); if (x) x.remove();
    var v = document.createElement('div'); v.id = 'fxLoupe';
    v.innerHTML = '<div class="fxbox"><button type="button" class="fxferme" aria-label="Fermer">✕</button></div>';
    v.firstChild.appendChild(c); document.body.appendChild(v); document.body.style.overflow = 'hidden';
  });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape') fermer(); });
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
    var h = '<div class="fxc' + (i.nonp ? ' np' : '') + (S ? ' st-' + f.statut : '') + '"' + (S ? ' style="border:2.5px solid ' + S[1] + '"' : '') + '><div class="fxh"' + (S ? ' style="background:' + S[2] + ';border-bottom-color:' + S[1] + '"' : '') + '><div class="fxn" style="border-color:' + (S ? S[1] : COUL) + ';color:' + (S ? S[1] : COUL) + '">' + n + '</div>' +
      (i.casaque ? '<img class="fxcas" src="' + E(i.casaque) + '" alt="" loading="lazy">' : '') +
      '<div class="fxm"><div class="fxnom">' + (window.lienCheval && i.nom ? lienCheval(i.nom) : E(nom)) + '</div>' + (sous ? '<div class="fxs">' + E(sous) + '</div>' : '') + '</div>' +
      (i.nonp ? '<span class="fxb" style="background:#7586A3">NON PARTANT</span>' : S ? '<span class="fxb" style="background:' + S[1] + '">' + S[0] + '</span>' : '') + '</div><div class="fxd">' +
      (inf.length ? '<div class="fxi">' + inf.map(function(x){ return '<span>' + x + '</span>'; }).join('') + '</div>' : '') + musique(i.mus) +
      // toutes les fiches de la même taille : le texte est coupé à la même hauteur, « Lire la suite » l'agrandit
      (f.com || f.pour || f.contre ? '<div class="fxt' + (long(f) ? ' cut' : '') + '">' + (f.com ? '<div class="fxcom">' + f.com + '</div>' : '') +
        (f.pour || f.contre ? '<div class="fxpc"><div class="fxp"><b class="l">POUR</b>' + (f.pour || '–') + '</div><div class="fxo"><b class="l">CONTRE</b>' + (f.contre || '–') + '</div></div>' : '') + '</div>' +
        (true ? '<button type="button" class="fxlire" aria-label="Agrandir la fiche"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21M10.5 7.5v6M7.5 10.5h6"/></svg> Agrandir</button>' : '') : '') +
      '</div></div>';
    return h;
    } finally { COUL = COUL0; }
  }
  // defs : { n: { com } } — fiche faite d'office à partir de ce que l'auteur a publié (12/12/2026), quand il n'a pas écrit de fiche
  // seul : la zone ne montre que ses propres chevaux (un jeu = ses chevaux, sans mélanger les autres jeux de la même course)
  function grille(k, nums, D, coul, defs, seul){
    var I = (D.infos || {})[k] || {}, P = I.partants || {}, F = {};
    (D.fiches || []).forEach(function(f){ if (f.r + '-' + f.c === k) F[f.n] = f; });
    // fiche écrite sans commentaire (statut, Pour / Contre) : le commentaire publié avec le jeu la complète
    for (var dn in (defs || {})) { if (!F[dn]) F[dn] = defs[dn]; else if (!F[dn].com) { var cp = {}; for (var kk in F[dn]) cp[kk] = F[dn][kk]; cp.com = defs[dn].com; F[dn] = cp; } }
    var L = []; nums.concat(seul ? [] : Object.keys(F).map(Number)).forEach(function(n){ if (n > 0 && L.indexOf(n) < 0) L.push(n); });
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
      var VU = {};
      Z.forEach(function(z){
        var nums = String(z.getAttribute('data-n') || '').split(',').map(Number).filter(function(n){ return n > 0; });
        // le commentaire publié avec le jeu devient le texte de la fiche du cheval (un seul cheval joué)
        var com = z.getAttribute('data-com'), defs = {};
        // data-comh : texte déjà prêt (HTML nettoyé par le serveur) — Vitrine, 16/12/2026
        if (com && nums.length === 1) defs[nums[0]] = { com: z.getAttribute('data-comh') ? com : E(com).replace(/\n/g, '<br>') };
        z.innerHTML = grille(z.getAttribute('data-k'), nums, D, o.couleur, defs, o.seul && nums.length > 0);
        if (o.seul) (nums.length ? nums : D.fiches.filter(function(f){ return f.r + '-' + f.c === z.getAttribute('data-k'); }).map(function(f){ return f.n; })).forEach(function(n){ VU[z.getAttribute('data-k') + '-' + n] = 1; });
      });
      var R = root.querySelector('.fc-reste'); if (!R) return;
      var reste = {}, ordre = [];
      // fiches écrites qui ne sont dans aucune zone (course sans jeu, ou cheval non joué quand les zones ne montrent que leurs chevaux)
      var horsZone = function(f){ var k = f.r + '-' + f.c; return o.seul ? !VU[k + '-' + f.n] : ks.indexOf(k) < 0; };
      D.fiches.forEach(function(f){ var k = f.r + '-' + f.c; if (!horsZone(f) || reste[k]) return; reste[k] = 1; ordre.push({ k: k, r: f.r, c: f.c }); });
      if (!ordre.length) { R.innerHTML = ''; return; }
      ordre.sort(function(a, b){ return a.r - b.r || ((D.infos[a.k] || {}).heure || 0) - ((D.infos[b.k] || {}).heure || 0); });
      var h = '', hip = null;
      ordre.forEach(function(x){
        var I = D.infos[x.k] || {}, H = I.hippo || ('R' + x.r);
        if (H !== hip) { hip = H; h += '<div class="' + (o.classeRub || 'rub') + '">' + E(H) + '</div>'; }
        h += '<div class="fc-t" data-k="' + x.k + '">C' + x.c + (I.heure ? ' · ' + hm(I.heure) : '') + (I.libelle ? ' — ' + E(I.libelle) : '') + '</div>' + (o.seul ? grille(x.k, D.fiches.filter(function(f){ return f.r + '-' + f.c === x.k && horsZone(f); }).map(function(f){ return f.n; }), D, o.couleur, null, true) : grille(x.k, [], D, o.couleur));
      });
      R.innerHTML = h;
    }).catch(function(){});
  }
  window.NTFC = { carte: carte, remplir: remplir, STATUT: STATUT, grille: grille };
})();
