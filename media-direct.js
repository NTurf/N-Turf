// Photos et vidéos envoyées directement depuis le téléphone (28/12/2026,
// demande de Bruno). Le fichier part chez un hébergeur gratuit extérieur qui
// fabrique le lien ; N-TURF ne l'héberge pas. Premier essai : Qu.ax, via le
// site (le fichier traverse sans être gardé). Si Qu.ax refuse, nouvel essai
// chez Catbox, autre hébergeur gratuit, toujours via le site.
// Ensuite seulement, le lien est enregistré sur N-TURF, en attente de
// publication directe, modération après coup. Image de couverture fabriquée sur le téléphone.
window.NTMedia = (function () {
  var MAX_VIDEO = 200 * 1024 * 1024, MAX_PHOTO = 20 * 1024 * 1024;
  function E(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function mo(n) { return (n / 1048576).toFixed(n >= 10485760 ? 0 : 1).replace('.', ',') + ' Mo'; }

  function xhr(url, methode, corps, entetes, onProgress) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open(methode, url, true);
      x.withCredentials = url.charAt(0) === '/';
      Object.keys(entetes || {}).forEach(function (k) { x.setRequestHeader(k, entetes[k]); });
      if (x.upload && onProgress) x.upload.onprogress = function (e) {
        if (e.lengthComputable) onProgress(Math.round(e.loaded * 100 / e.total));
      };
      x.onload = function () { resolve({ statut: x.status, texte: x.responseText || '' }); };
      x.onerror = function () { reject(new Error('reseau')); };
      x.ontimeout = function () { reject(new Error('delai')); };
      x.timeout = 10 * 60 * 1000;
      x.send(corps);
    });
  }

  // Photo allégée sur le téléphone (1600 px, JPEG) : envoi rapide, lisible partout.
  function allegerPhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) { b ? resolve(b) : reject(new Error('photo illisible')); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('photo illisible')); };
      img.src = url;
    });
  }

  // Image de couverture, comme une préface : une image de la vidéo, prise sur
  // le téléphone au début de la vidéo.
  function couvertureVideo(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file), v = document.createElement('video');
      var fini = false;
      var terminer = function (d) { if (!fini) { fini = true; URL.revokeObjectURL(url); resolve(d || null); } };
      v.muted = true; v.playsInline = true; v.preload = 'metadata';
      v.onloadedmetadata = function () {
        try { v.currentTime = Math.min(0.6, (v.duration || 1) / 3); } catch (e) { terminer(null); }
      };
      v.onseeked = function () {
        try {
          var k = Math.min(1, 640 / Math.max(v.videoWidth || 640, 1));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round((v.videoWidth || 640) * k));
          c.height = Math.max(1, Math.round((v.videoHeight || 360) * k));
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          terminer(c.toDataURL('image/jpeg', 0.72));
        } catch (e) { terminer(null); }
      };
      v.onerror = function () { terminer(null); };
      setTimeout(function () { terminer(null); }, 6000);
      v.src = url;
    });
  }

  function nomPropre(file, type) {
    var ext = type === 'photo' ? 'jpg' : ((file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4');
    if (type === 'video' && ['mp4', 'webm', 'mov', 'm4v'].indexOf(ext) < 0) ext = 'mp4';
    return 'n-turf-' + Date.now() + '.' + ext;
  }

  // Envoie le fichier chez l'hébergeur gratuit. Renvoie
  // { plateforme, url, couverture, type } ou lève une erreur en français simple.
  function envoyer(file, onProgress) {
    var type = /^image\//.test(file.type) ? 'photo' : 'video';
    if (type === 'video' && !/^video\//.test(file.type) && !/\.(mp4|webm|mov|m4v)$/i.test(file.name)) {
      return Promise.reject(new Error('Choisis une vidéo ou une photo de ton téléphone.'));
    }
    if (type === 'video' && file.size > MAX_VIDEO) {
      return Promise.reject(new Error('Vidéo trop lourde : ' + mo(file.size) + '. Maximum 200 Mo, une vidéo courte passe sans problème.'));
    }
    if (type === 'photo' && file.size > MAX_PHOTO) {
      return Promise.reject(new Error('Photo trop lourde : ' + mo(file.size) + '. Maximum 20 Mo.'));
    }
    var prep = type === 'photo'
      ? allegerPhoto(file).then(function (b) { return { blob: b, couverture: null }; })
        .catch(function () { throw new Error('Photo illisible sur ce téléphone. Choisis une photo JPG ou PNG.'); })
      : couvertureVideo(file).then(function (cov) { return { blob: file, couverture: cov }; });

    return prep.then(function (p) {
      var nom = nomPropre(file, type);
      var ext = nom.split('.').pop();
      var progression = function (pct) { if (onProgress) onProgress(pct); };
      var essai = function (hebergeur) {
        var fd = new FormData();
        if (hebergeur === 'catbox') {
          fd.append('reqtype', 'fileupload');
          fd.append('fileToUpload', p.blob, nom);
        } else {
          fd.append('files[]', p.blob, nom);
          fd.append('expiry', '-1'); // conservation permanente demandée, sans garantie
        }
        return xhr('/api/media-upload?type=' + type + '&ext=' + ext + '&hebergeur=' + hebergeur,
          'POST', fd, {}, progression);
      };
      var lire = function (r) {
        var d = null;
        try { d = JSON.parse(r.texte); } catch (e) { /* réponse illisible */ }
        if (r.statut === 401) throw new Error('Connecte-toi d’abord à ton compte.');
        if (d && d.erreur) throw new Error(d.erreur);
        return d;
      };
      return essai('quax').then(function (r) {
        var d = lire(r);
        if (d && d.ok && d.url) {
          return { plateforme: d.plateforme, url: d.url, embedUrl: d.embedUrl, ext: ext, couverture: p.couverture, type: type };
        }
        // Qu.ax a refusé : nouvel essai chez Catbox, autre hébergeur gratuit.
        if (onProgress) onProgress(0);
        return essai('catbox').then(function (r2) {
          var d2 = lire(r2);
          if (d2 && d2.ok && d2.url) {
            return { plateforme: d2.plateforme, url: d2.url, embedUrl: d2.embedUrl, ext: ext, couverture: p.couverture, type: type };
          }
          throw new Error('L’hébergeur gratuit n’a pas accepté l’envoi. Réessaie dans un instant, en Wi-Fi si possible.');
        });
      }).catch(function (e) {
        if (e && e.message && e.message !== 'reseau' && e.message !== 'delai') throw e;
        throw new Error('Envoi interrompu, connexion trop faible. Réessaie en Wi-Fi si possible, ta vidéo n’est pas perdue.');
      });
    });
  }

  // --- Affichage -----------------------------------------------------------
  var stylePose = false;
  function poserStyle() {
    if (stylePose) return; stylePose = true;
    var st = document.createElement('style');
    st.textContent =
      '.ntmed-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:12px}' +
      '.ntmed-card{overflow:hidden;border:1.5px solid #c3d0e6;border-radius:14px;background:#fff;box-shadow:0 2px 8px rgba(13,30,61,.08);text-align:left}' +
      '.ntmed-cover{position:relative;display:block;width:100%;aspect-ratio:16/9;padding:0;border:0;background:#0D1E3D;cursor:pointer;overflow:hidden}' +
      '.ntmed-cover img{width:100%;height:100%;display:block;object-fit:cover}' +
      '.ntmed-fond{display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:54px;background:linear-gradient(135deg,#0B3A8C,#1E5BB5)}' +
      '.ntmed-play{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;width:64px;height:64px;border-radius:50%;background:rgba(13,30,61,.88);color:#fff;font-size:27px;padding-left:4px;box-shadow:0 3px 14px rgba(0,0,0,.35)}' +
      '.ntmed-plat{position:absolute;left:10px;top:10px;padding:4px 9px;border-radius:999px;background:rgba(13,30,61,.9);color:#fff;font:800 13px Arial,sans-serif}' +
      '.ntmed-video{display:block;width:100%;aspect-ratio:16/9;border:0;background:#000}' +
      '.ntmed-photo{display:block;width:100%}.ntmed-photo img{width:100%;display:block;max-height:520px;object-fit:contain;background:#0D1E3D}' +
      '.ntmed-txt{padding:10px 12px 12px}.ntmed-txt small{color:#5b6b85;font-weight:700}' +
      '.ntmed-txt h3{margin:2px 0 5px;font-size:18px;line-height:1.25;color:#0D1E3D}' +
      '.ntmed-txt p{margin:0 0 7px;font-size:14.5px;line-height:1.45;color:#334155}.ntmed-txt a{font-weight:700}' +
      '@media(max-width:640px){.ntmed-grid{grid-template-columns:1fr}.ntmed-card{max-width:430px;width:100%;margin:0 auto}}';
    document.head.appendChild(st);
  }

  var DIRECT = { catbox: 1, quax: 1, pixeldrain: 1 };
  function cartes(liste, libelleJour) {
    poserStyle();
    return '<div class="ntmed-grid">' + (liste || []).map(function (v) {
      var jour = libelleJour ? libelleJour(v) : '';
      var tete;
      if (v.type === 'photo') {
        // 02/01/2027 (Bruno) : aucun clic sortant vers l'hébergeur (sa page
        // demande un don). La photo s'agrandit dans N-TURF (visionneuse).
        tete = '<span class="ntmed-photo">' +
          '<img class="hpage" src="' + E(v.embedUrl) + '" alt="' + E(v.titre) + '" loading="lazy"></span>';
      } else {
        tete = '<button type="button" class="ntmed-cover" data-ntmed="' + E(v.embedUrl) + '" data-ntplat="' + E(v.plateforme) +
          '" aria-label="Lire la vidéo : ' + E(v.titre) + '">' +
          (v.couverture ? '<img src="' + E(v.couverture) + '" alt="" loading="lazy">' : '<span class="ntmed-fond">🎬</span>') +
          '<span class="ntmed-play" aria-hidden="true">▶</span><span class="ntmed-plat">' + E(v.plateformeNom) + '</span></button>';
      }
      return '<article class="ntmed-card">' + tete + '<div class="ntmed-txt">' +
        (jour ? '<small>' + E(jour) + '</small>' : '') + '<h3>' + E(v.titre) + '</h3>' +
        (v.description ? '<p>' + E(v.description) + '</p>' : '') +
        (v.type === 'photo' ? '' : '<a href="' + E(v.url) + '" target="_blank" rel="noopener noreferrer">' +
        'Ouvrir sur ' + E(v.plateformeNom) + ' ↗</a>') + '</div></article>';
    }).join('') + '</div>';
  }

  function brancher(root) {
    (root || document).querySelectorAll('[data-ntmed]').forEach(function (b) {
      if (b.getAttribute('data-ntmed-ok')) return;
      b.setAttribute('data-ntmed-ok', '1');
      b.onclick = function () {
        var src = b.getAttribute('data-ntmed'), plat = b.getAttribute('data-ntplat');
        if (DIRECT[plat]) {
          var v = document.createElement('video');
          v.className = 'ntmed-video'; v.src = src; v.controls = true;
          v.autoplay = true; v.playsInline = true; v.preload = 'auto';
          var img = b.querySelector('img');
          if (img && img.src) v.poster = img.src;
          b.replaceWith(v);
          if (v.play) v.play().catch(function () { /* le membre appuiera sur lecture */ });
          return;
        }
        if (plat === 'youtube' || plat === 'vimeo') src += (src.indexOf('?') >= 0 ? '&' : '?') + 'autoplay=1';
        if (plat === 'dailymotion') src += '?autoplay=1';
        var f = document.createElement('iframe');
        f.className = 'ntmed-video'; f.src = src; f.title = b.getAttribute('aria-label') || 'Vidéo';
        f.loading = 'lazy'; f.referrerPolicy = 'strict-origin-when-cross-origin';
        f.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
        f.allowFullscreen = true;
        b.replaceWith(f);
      };
    });
  }

  return { envoyer: envoyer, cartes: cartes, brancher: brancher, echapper: E };
})();
