/* Visionneuse d'affiches N-TURF (30/12/2026, Bruno) : au clic ou au
   toucher sur une affiche (img.hpage), elle s'ouvre en plein écran à
   la taille maximale lisible de l'écran, pas en colonne étroite au
   centre. Zoom par boutons + et −, pincement à deux doigts, double
   toucher, déplacement au doigt ou à la souris, fermeture par la
   croix, un toucher à côté de l'image ou la touche Échap. L'image
   source est chargée telle quelle, en pleine résolution. */
(function () {
  var style = document.createElement('style');
  style.textContent =
    '#lb{position:fixed;inset:0;background:rgba(13,30,61,.97);z-index:80;display:flex;flex-direction:column;padding:0}' +
    '#lb[hidden]{display:none}' +
    '#lb .lb-bar{display:flex;gap:6px;align-items:center;justify-content:center;padding:8px;flex:none;flex-wrap:wrap}' +
    '#lb .lb-bar button{border:1.5px solid #C9960C;border-radius:0;background:#fff;color:#174A8B;font:inherit;font-size:15px;font-weight:600;min-width:46px;height:42px;padding:0 14px;cursor:pointer}' +
    '#lb .lb-bar button.lb-x{background:#174A8B;color:#fff;border-color:#174A8B;margin-left:10px}' +
    '#lb .lb-scroll{flex:1;overflow:auto;width:100%;touch-action:none;cursor:grab}' +
    '#lb .lb-scroll:active{cursor:grabbing}' +
    '#lb img{display:block;margin:0 auto;max-width:none;max-height:none;background:#fff;user-select:none;-webkit-user-drag:none}';
  document.head.appendChild(style);

  var lb = document.getElementById('lb');
  if (!lb) { lb = document.createElement('div'); lb.id = 'lb'; lb.hidden = true; document.body.appendChild(lb); }
  lb.innerHTML =
    '<div class="lb-bar">' +
    '<button type="button" data-z="-" aria-label="Réduire">−</button>' +
    '<button type="button" data-z="0">Pleine largeur</button>' +
    '<button type="button" data-z="+" aria-label="Agrandir">+</button>' +
    '<button type="button" data-z="x" class="lb-x">✕ Fermer</button>' +
    '</div><div class="lb-scroll"><img alt=""></div>';
  var scroll = lb.querySelector('.lb-scroll'), img = lb.querySelector('img');
  var largeur = 0, base = 0, scrollPage = 0;

  function appliquer() {
    img.style.width = Math.round(largeur) + 'px';
    img.style.height = 'auto';
  }
  function pleineLargeur() {
    var nat = img.naturalWidth || 760;
    /* Taille maximale lisible : toute la largeur de l'écran, en
       agrandissant un peu au-delà de la résolution source sur grand
       écran pour que le texte des cartes se lise sans effort. */
    base = Math.min(window.innerWidth, Math.max(nat, Math.min(1080, window.innerWidth * 0.72)));
    largeur = base;
    appliquer();
    scroll.scrollTop = 0;
    scroll.scrollLeft = Math.max(0, (largeur - scroll.clientWidth) / 2);
  }
  function zoom(facteur, cx, cy) {
    var avant = largeur;
    largeur = Math.max(260, Math.min(3200, largeur * facteur));
    if (largeur === avant) return;
    var r = largeur / avant;
    var px = (cx == null ? scroll.clientWidth / 2 : cx) + scroll.scrollLeft;
    var py = (cy == null ? scroll.clientHeight / 2 : cy) + scroll.scrollTop;
    appliquer();
    scroll.scrollLeft = px * r - (cx == null ? scroll.clientWidth / 2 : cx);
    scroll.scrollTop = py * r - (cy == null ? scroll.clientHeight / 2 : cy);
  }
  function ouvrir(src, alt) {
    scrollPage = window.scrollY || 0;
    img.alt = alt || '';
    img.onload = pleineLargeur;
    img.src = src;
    lb.hidden = false;
    document.body.style.overflow = 'hidden';
    if (img.complete && img.naturalWidth) pleineLargeur();
  }
  function fermer() {
    lb.hidden = true;
    img.removeAttribute('src');
    document.body.style.overflow = '';
    window.scrollTo(0, scrollPage);
  }

  document.addEventListener('click', function (e) {
    var im = e.target.closest ? e.target.closest('img.hpage') : null;
    if (im) { e.preventDefault(); ouvrir(im.currentSrc || im.src, im.alt); }
  });
  lb.querySelector('.lb-bar').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button[data-z]') : null;
    if (!b) return;
    var z = b.getAttribute('data-z');
    if (z === 'x') fermer();
    else if (z === '0') pleineLargeur();
    else zoom(z === '+' ? 1.3 : 1 / 1.3);
  });
  document.addEventListener('keydown', function (e) {
    if (lb.hidden) return;
    if (e.key === 'Escape') fermer();
    else if (e.key === '+' || e.key === '=') zoom(1.3);
    else if (e.key === '-') zoom(1 / 1.3);
  });

  /* Déplacement au doigt ou à la souris, pincement à deux doigts,
     double toucher pour agrandir ou revenir en pleine largeur. */
  var pointeurs = {}, dernier = null, pince = 0, bouge = 0, dernierToucher = 0;
  scroll.addEventListener('pointerdown', function (e) {
    pointeurs[e.pointerId] = { x: e.clientX, y: e.clientY };
    dernier = { x: e.clientX, y: e.clientY };
    bouge = 0;
    var ids = Object.keys(pointeurs);
    if (ids.length === 2) {
      var a = pointeurs[ids[0]], b = pointeurs[ids[1]];
      pince = Math.hypot(a.x - b.x, a.y - b.y);
    }
    scroll.setPointerCapture(e.pointerId);
  });
  scroll.addEventListener('pointermove', function (e) {
    if (!pointeurs[e.pointerId]) return;
    pointeurs[e.pointerId] = { x: e.clientX, y: e.clientY };
    var ids = Object.keys(pointeurs);
    if (ids.length === 2 && pince) {
      var a = pointeurs[ids[0]], b = pointeurs[ids[1]];
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 0) {
        zoom(d / pince, (a.x + b.x) / 2, (a.y + b.y) / 2 - scroll.getBoundingClientRect().top);
        pince = d;
      }
      bouge = 99;
      return;
    }
    if (dernier) {
      var dx = e.clientX - dernier.x, dy = e.clientY - dernier.y;
      bouge += Math.abs(dx) + Math.abs(dy);
      scroll.scrollLeft -= dx;
      scroll.scrollTop -= dy;
      dernier = { x: e.clientX, y: e.clientY };
    }
  });
  function finPointeur(e) {
    var etaitSeul = Object.keys(pointeurs).length === 1;
    delete pointeurs[e.pointerId];
    if (!Object.keys(pointeurs).length) { dernier = null; pince = 0; }
    if (etaitSeul && bouge < 6) {
      var maintenant = Date.now();
      if (maintenant - dernierToucher < 350) {
        dernierToucher = 0;
        if (largeur > base * 1.05) pleineLargeur();
        else zoom(1.8, e.clientX, e.clientY - scroll.getBoundingClientRect().top);
      } else {
        dernierToucher = maintenant;
        /* Toucher à côté de l'image ferme, après le délai du double toucher */
        if (e.target === scroll) setTimeout(function () { if (dernierToucher === maintenant && !lb.hidden) fermer(); }, 360);
      }
    }
  }
  scroll.addEventListener('pointerup', finPointeur);
  scroll.addEventListener('pointercancel', finPointeur);
  scroll.addEventListener('wheel', function (e) {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY - scroll.getBoundingClientRect().top); }
  }, { passive: false });
})();
