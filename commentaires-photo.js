// Commentaires des membres sous les photos / sur la page du photographe (26/12/2026).
// Usage : <div data-com-photo="photo_pro:12"></div> (ou photo_membre:12, fiche:12),
// puis NTComPhoto.monter() après l'affichage. Nom et date, félicitations, suppression par Bruno.
var NTComPhoto = (function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function dateFr(s) {
    if (!s) return '';
    var p = String(s).slice(0, 16).split(/[T ]/);
    var j = (p[0] || '').split('-');
    return j.length === 3 ? j[2] + '/' + j[1] + '/' + j[0] + (p[1] ? ' à ' + p[1] : '') : String(s);
  }
  function ligne(c) {
    return '<div data-com-id="' + c.id + '" style="padding:6px 0;border-top:1px solid #E3EAF5;text-align:left">' +
      '<div style="font-size:13px;color:#5B6B85"><b>' + esc(c.auteur) + '</b> · ' + esc(dateFr(c.cree)) +
      (c.peutSupprimer ? ' <button type="button" data-com-suppr="' + c.id + '" title="Supprimer ce commentaire" style="border:0;background:none;cursor:pointer;font-size:13px">🗑️</button>' : '') + '</div>' +
      '<div style="white-space:pre-wrap;line-height:1.45">' + esc(c.texte) + '</div></div>';
  }
  function monter(racine) {
    var zones = Array.prototype.slice.call((racine || document).querySelectorAll('[data-com-photo]:not([data-com-fait])'));
    if (!zones.length) return;
    zones.forEach(function (z) { z.setAttribute('data-com-fait', '1'); });
    var cibles = zones.map(function (z) { return z.getAttribute('data-com-photo'); });
    fetch('/api/acteurs/commentaires-photo?cibles=' + encodeURIComponent(cibles.join(',')), { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.json(); }).then(function (d) {
        var par = {};
        (d.commentaires || []).forEach(function (c) { var k = c.cibleType + ':' + c.cibleId; (par[k] = par[k] || []).push(c); });
        zones.forEach(function (z) {
          var cle = z.getAttribute('data-com-photo'), liste = par[cle] || [];
          var titre = cle.indexOf('fiche:') === 0 ? '💬 Féliciter le photographe' : '💬 Commentaires';
          z.innerHTML = '<div style="margin-top:8px"><div style="font-weight:700;font-size:14px;text-align:left">' + titre +
            (liste.length ? ' (' + liste.length + ')' : '') + '</div>' +
            '<div data-com-liste>' + (liste.length ? liste.map(ligne).join('') : '<p style="margin:4px 0;font-size:13px;color:#5B6B85;text-align:left">Aucun commentaire pour le moment. Un petit mot pour féliciter ?</p>') + '</div>' +
            (d.connecte
              ? '<div style="display:flex;gap:6px;margin-top:6px"><input type="text" maxlength="500" data-com-texte placeholder="Féliciter, dire ce que tu aimes…" style="flex:1;min-width:0;padding:10px;border:1px solid #C3D0E6;border-radius:10px">' +
                '<button type="button" class="btn" data-com-envoyer style="padding:10px 14px">Envoyer</button></div><p data-com-msg style="margin:4px 0 0;font-size:13px;font-weight:700;text-align:left"></p>'
              : '<p style="margin:6px 0 0;font-size:13px;text-align:left"><a href="/compte.html">Connecte-toi</a> pour féliciter le photographe.</p>') +
            '</div>';
          brancher(z, cle);
        });
      }).catch(function () { /* commentaires indisponibles : la page reste lisible */ });
  }
  function brancher(z, cle) {
    z.addEventListener('click', function (ev) {
      var suppr = ev.target.closest && ev.target.closest('[data-com-suppr]');
      if (suppr) {
        if (!confirm('Supprimer ce commentaire ?')) return;
        fetch('/api/acteurs/commentaires-photo', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'supprimer', id: +suppr.getAttribute('data-com-suppr') }) })
          .then(function (r) { return r.json(); }).then(function (r) {
            if (r.erreur) { alert(r.erreur); return; }
            var l = z.querySelector('[data-com-id="' + r.supprime + '"]'); if (l) l.remove();
          }).catch(function () { alert('Suppression impossible, réessaie.'); });
        return;
      }
      if (!ev.target.closest || !ev.target.closest('[data-com-envoyer]')) return;
      var inp = z.querySelector('[data-com-texte]'), msg = z.querySelector('[data-com-msg]'), btn = ev.target.closest('[data-com-envoyer]');
      var texte = inp.value.trim();
      if (texte.length < 2) { msg.textContent = 'Écris un petit mot d\'abord.'; return; }
      var p = cle.split(':');
      btn.disabled = true; msg.textContent = '⏳ Envoi…';
      fetch('/api/acteurs/commentaires-photo', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cibleType: p[0], cibleId: +p[1], texte: texte }) })
        .then(function (r) { return r.json(); }).then(function (r) {
          btn.disabled = false;
          if (r.erreur) { msg.textContent = '❌ ' + r.erreur; return; }
          var liste = z.querySelector('[data-com-liste]');
          if (liste.querySelector('p')) liste.innerHTML = '';
          liste.insertAdjacentHTML('beforeend', ligne(r.commentaire));
          inp.value = ''; msg.textContent = '✅ Merci, commentaire publié !';
        }).catch(function () { btn.disabled = false; msg.textContent = 'Envoi impossible, réessaie.'; });
    });
    var inp = z.querySelector('[data-com-texte]');
    if (inp) inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); z.querySelector('[data-com-envoyer]').click(); } });
  }
  return { monter: monter };
})();
