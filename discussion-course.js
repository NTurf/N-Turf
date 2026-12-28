// Mini discussion de la course (28/12/2026, Bruno) : avant ou après la course,
// messages immédiats, sans validation et sans fer à gagner. Compact et replié :
// le nombre de messages se voit d'un coup d'œil, la discussion s'ouvre au choix,
// sur téléphone comme sur ordinateur, sans descendre sans fin.
var NTDiscussion = (function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function heure(s) {
    var p = String(s || '').replace('T', ' ').split(' '), j = (p[0] || '').split('-');
    return (j.length === 3 ? j[2] + '/' + j[1] + ' ' : '') + String(p[1] || '').slice(0, 5).replace(':', 'h');
  }
  function ligne(m) {
    return '<div data-disc-id="' + m.id + '" style="padding:6px 0;border-top:1px solid #E3EAF5;text-align:left">' +
      '<div style="font-size:13px;color:#5B6B85"><b>' + esc(m.auteur) + '</b> · ' + esc(heure(m.cree)) +
      (m.signalements ? ' · <b style="color:#c62832">⚠ signalé ' + m.signalements + ' fois</b>' : '') +
      (m.peutSupprimer ? ' <button type="button" data-disc-suppr="' + m.id + '" title="Supprimer ce message" style="border:0;background:none;cursor:pointer;font-size:13px;padding:4px;min-height:32px">🗑️</button>' : '') +
      (m.peutSignaler ? ' <button type="button" data-disc-signal="' + m.id + '" title="Signaler ce message à Bruno" style="border:0;background:none;cursor:pointer;font-size:12.5px;color:#5B6B85;padding:4px;min-height:32px">Signaler</button>' : '') +
      '</div><div style="white-space:pre-wrap;line-height:1.45">' + esc(m.texte) + '</div></div>';
  }
  function monter(z, cible, libelle) {
    if (!z || z.getAttribute('data-disc-fait')) return;
    z.setAttribute('data-disc-fait', '1');
    var q = 'pays=' + encodeURIComponent(cible.pays || 'FR') + '&jour=' + encodeURIComponent(cible.jour) +
      '&reunion=' + cible.reunion + '&course=' + cible.course;
    fetch('/api/discussion-course?' + q, { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.json(); }).then(function (d) {
        if (d.erreur) { z.innerHTML = ''; return; }
        var liste = d.messages || [], dernier = liste[liste.length - 1];
        z.innerHTML = '<details' + (liste.length ? '' : '') + ' style="text-align:left">' +
          '<summary style="cursor:pointer;font-weight:800;font-size:15.5px;padding:4px 0;min-height:32px">💬 Mini discussion de la course' +
          (liste.length ? ' (' + liste.length + ')' : '') +
          (dernier ? ' <span style="font-weight:600;font-size:13px;color:#5B6B85">· dernier message de ' + esc(dernier.auteur) + '</span>' : '') +
          '</summary>' +
          '<p style="margin:4px 0 0;font-size:13px;color:#5B6B85">Avant ou après la course, dites ce que vous en pensez. Les messages paraissent tout de suite, sans validation. Aucun fer à gagner ici : c\'est juste pour discuter.</p>' +
          '<div data-disc-liste style="max-height:340px;overflow:auto;margin-top:4px">' +
          (liste.length ? liste.map(ligne).join('') : '<p style="margin:6px 0;font-size:13.5px;color:#5B6B85">Aucun message pour le moment. À toi de commencer.</p>') + '</div>' +
          (d.connecte
            ? '<div style="margin-top:8px"><textarea maxlength="500" rows="2" data-disc-texte placeholder="Ton message sur cette course…" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #C3D0E6;border-radius:10px;font:inherit"></textarea>' +
              '<button type="button" class="btn" data-disc-envoyer style="margin-top:6px;padding:10px 16px;min-height:44px">Envoyer</button>' +
              '<p data-disc-msg style="margin:5px 0 0;font-size:13.5px;font-weight:700"></p></div>'
            : '<p style="margin:8px 0 0;font-size:13.5px"><a href="/inscription.html#connexion">Connecte-toi</a> pour participer à la discussion.</p>') +
          '</details>';
        var det = z.querySelector('details'), lst = z.querySelector('[data-disc-liste]');
        if (det && lst) det.addEventListener('toggle', function () { if (det.open) lst.scrollTop = lst.scrollHeight; });
        brancher(z, cible, libelle);
      }).catch(function () { z.innerHTML = ''; });
  }
  function brancher(z, cible, libelle) {
    z.addEventListener('click', function (ev) {
      var suppr = ev.target.closest && ev.target.closest('[data-disc-suppr]');
      var signal = ev.target.closest && ev.target.closest('[data-disc-signal]');
      var envoyer = ev.target.closest && ev.target.closest('[data-disc-envoyer]');
      function poster(b) {
        return fetch('/api/discussion-course', { method: 'POST', credentials: 'same-origin',
          headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(function (r) { return r.json(); });
      }
      if (suppr) {
        if (!confirm('Supprimer ce message ?')) return;
        poster({ action: 'supprimer', id: +suppr.getAttribute('data-disc-suppr') }).then(function (r) {
          if (r.erreur) { alert(r.erreur); return; }
          var l = z.querySelector('[data-disc-id="' + r.supprime + '"]'); if (l) l.remove();
        }).catch(function () { alert('Suppression impossible, réessaie.'); });
        return;
      }
      if (signal) {
        if (!confirm('Signaler ce message à Bruno ?')) return;
        poster({ action: 'signaler', id: +signal.getAttribute('data-disc-signal') }).then(function (r) {
          if (r.erreur) { alert(r.erreur); return; }
          signal.outerHTML = '<span style="font-size:12.5px;color:#5B6B85">Signalé, merci.</span>';
        }).catch(function () { alert('Signalement impossible, réessaie.'); });
        return;
      }
      if (!envoyer) return;
      var inp = z.querySelector('[data-disc-texte]'), msg = z.querySelector('[data-disc-msg]');
      var texte = inp.value.trim();
      if (texte.length < 2) { msg.textContent = 'Écris un petit message d\'abord.'; return; }
      envoyer.disabled = true; msg.textContent = '⏳ Envoi…';
      poster({ pays: cible.pays || 'FR', jour: cible.jour, reunion: cible.reunion, course: cible.course,
        libelle: libelle || '', texte: texte }).then(function (r) {
        envoyer.disabled = false;
        if (r.erreur) { msg.textContent = '❌ ' + r.erreur; return; }
        inp.value = ''; msg.textContent = '✅ Message publié.';
        var lst = z.querySelector('[data-disc-liste]');
        if (r.message && lst) {
          if (lst.querySelector('p')) lst.innerHTML = '';
          lst.insertAdjacentHTML('beforeend', ligne(r.message));
          lst.scrollTop = lst.scrollHeight;
        }
      }).catch(function () { envoyer.disabled = false; msg.textContent = 'Envoi impossible, réessaie.'; });
    });
  }
  return { monter: monter };
})();
