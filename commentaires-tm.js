// Commentaires Racing Life (27/12/2026, Bruno) : commenter la course de ses chevaux
// ses montes et ses chevaux du concours Racing Life seulement. Usage :
//   <div data-com-tm="concours-tm:2026-12-28" data-com-libelle="Mes chevaux du concours Racing Life du 28/12/2026"></div>
// puis NTComTM.monter() après l'affichage. Commentaire court, validation par Bruno,
// prime en fers après validation. Compact : téléphone comme ordinateur, rien à
// descendre sans fin, les commentaires validés d'abord, le formulaire en dessous.
var NTComTM = (function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function dateFr(s) {
    if (!s) return '';
    var p = String(s).slice(0, 16).split(/[T ]/), j = (p[0] || '').split('-');
    return j.length === 3 ? j[2] + '/' + j[1] + '/' + j[0] : String(s);
  }
  function etat(c) {
    if (!c.moi) return '';
    if (c.statut === 'valide') return c.paye ? ' · ✅ validé, prime en fers versée' : ' · ✅ validé';
    if (c.statut === 'refuse') return ' · ✖ refusé par Bruno';
    return ' · ⏳ en attente de validation par Bruno';
  }
  // Marque claire demandée par Bruno (28/12/2026) : on doit voir d'un coup d'œil
  // si le commentaire est déjà fait ou encore à faire, sans ouvrir la case.
  function badge(mien, connecte, ecurie, ficheDejaRemplie) {
    var base = 'display:inline-block;padding:4px 10px;border-radius:999px;font-size:13px;font-weight:800;vertical-align:middle';
    if (ficheDejaRemplie && !(mien && mien.statut === 'refuse'))
      return '<span data-com-badge style="' + base + ';background:#1E7A34;color:#fff">✅ Fiche déjà remplie · rien à réécrire</span>';
    if (mien && mien.statut === 'valide')
      return '<span data-com-badge style="' + base + ';background:#1E7A34;color:#fff">✅ Commentaire fait' + (mien.paye ? ' · validé, prime versée' : ' · validé') + '</span>';
    if (mien && mien.statut === 'refuse')
      return '<span data-com-badge style="' + base + ';background:#FDEAEA;color:#8E1F28;border:1.5px solid #E5A3AB">✖ Commentaire refusé · à refaire</span>';
    if (mien)
      return '<span data-com-badge style="' + base + ';background:#1E7A34;color:#fff">✅ Commentaire fait · en attente de validation</span>';
    if (connecte && ecurie)
      return '<span data-com-badge style="' + base + ';background:#FFF3D6;color:#7A4A00;border:1.5px solid #E8A33D">✍️ Commentaire à faire</span>';
    return '';
  }
  // Met à jour les boutons des chevaux (Mes commentaires, Un cheval par course) :
  // vert « ✅ fait » quand le commentaire existe, orange « ✍️ à faire » sinon.
  function marquerCible(cle, statut) {
    document.querySelectorAll('[data-com-cible]').forEach(function (b) {
      if (b.getAttribute('data-com-cible') !== cle) return;
      var fait = statut === 'valide' || statut === 'attente';
      b.classList.toggle('fait', fait);
      b.classList.toggle('afaire', !fait);
      var e = b.querySelector('[data-com-etat]');
      if (e) e.textContent = statut === 'valide' ? '✅ commentaire fait'
        : statut === 'attente' ? '✅ commentaire fait · en attente'
        : statut === 'refuse' ? '✖ commentaire à refaire' : '✍️ commentaire à faire';
    });
  }
  // Brouillon gardé sur l'appareil tant que l'envoi n'est pas confirmé par le site :
  // un commentaire écrit ne doit plus se perdre en quittant la page.
  function brouillon(cle) {
    try { return localStorage.getItem('nt-com-brouillon:' + cle) || ''; } catch (e) { return ''; }
  }
  function garderBrouillon(cle, texte) {
    try {
      if (texte) localStorage.setItem('nt-com-brouillon:' + cle, texte);
      else localStorage.removeItem('nt-com-brouillon:' + cle);
    } catch (e) { /* stockage refusé : le commentaire reste dans la case */ }
  }
  function ligne(c) {
    return '<div data-com-id="' + c.id + '"' + (c.moi ? ' data-com-moi="1"' : '') + ' style="padding:6px 0;border-top:1px solid #E3EAF5;text-align:left">' +
      '<div style="font-size:13px;color:#5B6B85"><b>' + esc(c.ecurie || c.auteur) + '</b>' +
      (c.ecurie && c.auteur ? ' (' + esc(c.auteur) + ')' : '') + ' · ' + esc(dateFr(c.cree)) + esc(etat(c)) +
      (c.peutSupprimer ? ' <button type="button" data-com-suppr="' + c.id + '" title="Supprimer ce commentaire" style="border:0;background:none;cursor:pointer;font-size:13px;padding:4px">🗑️</button>' : '') + '</div>' +
      '<div style="white-space:pre-wrap;line-height:1.45">' + esc(c.texte) + '</div></div>';
  }
  function monter(racine) {
    var zones = Array.prototype.slice.call((racine || document).querySelectorAll('[data-com-tm]:not([data-com-fait])'));
    if (!zones.length) return;
    zones.forEach(function (z) { z.setAttribute('data-com-fait', '1'); });
    var cibles = zones.map(function (z) { return z.getAttribute('data-com-tm'); });
    fetch('/api/commentaires-tm?cibles=' + encodeURIComponent(cibles.join(',')), { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.json(); }).then(function (d) {
        var par = {};
        (d.commentaires || []).forEach(function (c) {
          (par[c.cible] = par[c.cible] || []).push(c);
          // même cheval, même jour : retrouver le commentaire même si la réunion
          // ou le numéro de course a été corrigé après l'écriture
          var m = String(c.cible || '').match(/^(course-cheval:(?:Trot|Galop)\|[^|]+\|\d{4}-\d{2}-\d{2})\|/);
          if (m) (par[m[1]] = par[m[1]] || []).push(c);
        });
        zones.forEach(function (z) {
          var cle = z.getAttribute('data-com-tm');
          var prefixe = (cle.match(/^(course-cheval:(?:Trot|Galop)\|[^|]+\|\d{4}-\d{2}-\d{2})\|/) || [])[1];
          var vus = {}, liste = (par[cle] || []).concat(prefixe ? (par[prefixe] || []) : []).filter(function (c) {
            if (vus[c.id]) return false; vus[c.id] = 1; return true;
          });
          var mien = liste.filter(function (c) { return c.moi && c.statut !== 'refuse'; })[0];
          var mienTous = mien || liste.filter(function (c) { return c.moi; })[0];
          var titre = z.getAttribute('data-com-titre') || '💬 Commentaires des joueurs';
          var cheval = z.getAttribute('data-com-cheval') || '';
          // 01/01/2027 (Bruno) : avant d'écrire, on doit voir en gros de quel
          // cheval, de quelle date, de quelle réunion et de quelle course il
          // s'agit, galopeurs compris. L'identification vient de la cible et
          // du libellé, jamais devinée.
          var libelle = z.getAttribute('data-com-libelle') || '';
          var ident = '';
          var mc = cle.match(/^course-cheval:(Trot|Galop)\|([^|]+)\|(\d{4}-\d{2}-\d{2})\|(\d{1,2})\|(\d{1,2})$/);
          var mm = cle.match(/^monte:(\d{4}-\d{2}-\d{2})\|(\d{1,2})\|(\d{1,2})$/);
          var mu = cle.match(/^un-par-course-cheval:(\d{4}-\d{2}-\d{2})\|(\d{1,2})\|(\d{1,2})\|([^|]+)$/);
          var mk = cle.match(/^concours-tm:(\d{4}-\d{2}-\d{2})$/);
          if (mc) ident = mc[2] + ' · ' + mc[1] + ' · ' + dateFr(mc[3]) + ' · Réunion ' + (+mc[4]) + ' · Course ' + (+mc[5]) + ' (R' + (+mc[4]) + 'C' + (+mc[5]) + ')';
          else if (mm) ident = (libelle ? libelle + ' · ' : '') + dateFr(mm[1]) + ' · Réunion ' + (+mm[2]) + ' · Course ' + (+mm[3]) + ' (R' + (+mm[2]) + 'C' + (+mm[3]) + ')';
          else if (mu) ident = mu[4] + ' · ' + dateFr(mu[1]) + ' · Réunion 1 · Course ' + (+mu[2]) + ' (R1C' + (+mu[2]) + ') · n° ' + (+mu[3]);
          else if (mk) ident = 'Concours Racing Life · ' + dateFr(mk[1]);
          else if (libelle) ident = libelle;
          var ficheDejaRemplie = !!z.getAttribute('data-com-lecture-seule');
          z.innerHTML = '<div style="margin-top:10px;border-top:2px solid #CFE0C3;padding-top:8px">' +
            '<div style="font-weight:800;font-size:15px;text-align:left">' + esc(titre) + (liste.length ? ' (' + liste.length + ')' : '') + ' ' + badge(mienTous, d.connecte, d.ecurie, ficheDejaRemplie) + '</div>' +
            (ident ? '<div data-com-ident style="margin:7px 0 2px;padding:10px 12px;border:2px solid #CFE0C3;background:#F2F7F0;text-align:left;font-size:16px;line-height:1.45">Vous commentez :<br><b style="font-size:19px">' + esc(ident) + '</b>' + (libelle && ident.indexOf(libelle) < 0 ? '<br><span style="font-size:14px;color:#5B6B85">' + esc(libelle) + '</span>' : '') + '</div>' : cheval ? '<div style="margin:7px 0 2px;padding:10px 12px;border:2px solid #CFE0C3;background:#F2F7F0;text-align:left;font-size:17px">Vous commentez : <b style="font-size:20px">' + esc(cheval) + '</b></div>' : '') +
             '<p style="margin:3px 0 0;font-size:13px;color:#5B6B85;text-align:left"><b>Une seule fiche par cheval et par course.</b> Si tu l\'as déjà remplie comme propriétaire, en monte ou en concours, elle est reprise ici : rien à réécrire. Après validation par Bruno, tu es payé <b>pour chaque chose</b> où ce cheval était sélectionné.</p>' +
            '<div data-com-liste>' + (liste.length ? liste.map(ligne).join('') : ficheDejaRemplie ? '' : '<p style="margin:4px 0;font-size:13px;color:#5B6B85;text-align:left">Aucun commentaire validé pour le moment. À toi de commencer.</p>') + '</div>' +
            (ficheDejaRemplie
              ? '<p style="margin:6px 0 0;font-size:13.5px;font-weight:700;text-align:left">✅ Fiche unique déjà remplie ci-dessus : rien d\'autre à écrire ici. Après validation, elle est payée pour chaque chose où ce cheval était sélectionné.</p>'
              : !d.connecte
              ? '<p style="margin:6px 0 0;font-size:13.5px;text-align:left"><a href="/compte.html">Connecte-toi</a> pour commenter et recevoir la prime en fers.</p>'
              : !d.ecurie
                ? '<p style="margin:6px 0 0;font-size:13.5px;text-align:left">Crée d\'abord ton écurie dans <a href="/mon-ecurie.html">Racing Life</a> : la prime du commentaire est versée en fers, sur ton compte du jeu.</p>'
                : mien && mien.paye
                  ? '<p style="margin:6px 0 0;font-size:13.5px;font-weight:700;text-align:left">✅ Ton commentaire est validé et ta prime en fers est versée.</p>'
                  : '<div style="margin-top:7px"><textarea maxlength="500" rows="2" data-com-texte placeholder="' + (cheval ? 'Ton commentaire sur ' + esc(cheval) + '…' : 'Ton commentaire, en quelques mots…') + '" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #C3D0E6;border-radius:10px;font:inherit">' + esc(mien ? mien.texte : brouillon(cle)) + '</textarea>' +
                    '<button type="button" class="btn" data-com-envoyer style="margin-top:6px;padding:10px 16px;min-height:44px">' + (mien ? 'Corriger mon commentaire' : 'Envoyer mon commentaire') + '</button>' +
                    '<p data-com-msg style="margin:5px 0 0;font-size:13.5px;font-weight:700;text-align:left"></p></div>') +
            '</div>';
          if (mienTous) marquerCible(cle, mienTous.statut);
          else if (ficheDejaRemplie) marquerCible(cle, 'attente');
          brancher(z, cle);
        });
      }).catch(function () { /* commentaires indisponibles : la page reste lisible */ });
  }
  function brancher(z, cle) {
    z.addEventListener('input', function (ev) {
      if (ev.target && ev.target.hasAttribute && ev.target.hasAttribute('data-com-texte'))
        garderBrouillon(cle, ev.target.value.trim());
    });
    z.addEventListener('click', function (ev) {
      var suppr = ev.target.closest && ev.target.closest('[data-com-suppr]');
      if (suppr) {
        if (!confirm('Supprimer ce commentaire ?')) return;
        fetch('/api/commentaires-tm', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'supprimer', id: +suppr.getAttribute('data-com-suppr') }) })
          .then(function (r) { return r.json(); }).then(function (r) {
            if (r.erreur) { alert(r.erreur); return; }
            var l = z.querySelector('[data-com-id="' + r.supprime + '"]');
            var etaitMien = l && l.getAttribute('data-com-moi');
            if (l) l.remove();
            if (etaitMien) {
              marquerCible(cle, null);
              var bg = z.querySelector('[data-com-badge]');
              if (bg) bg.outerHTML = badge(null, true, true);
            }
          }).catch(function () { alert('Suppression impossible, réessaie.'); });
        return;
      }
      if (!ev.target.closest || !ev.target.closest('[data-com-envoyer]')) return;
      var inp = z.querySelector('[data-com-texte]'), msg = z.querySelector('[data-com-msg]'), btn = ev.target.closest('[data-com-envoyer]');
      var texte = inp.value.trim();
      btn.disabled = true; msg.textContent = '⏳ Envoi…';
      fetch('/api/commentaires-tm', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cible: cle, libelle: z.getAttribute('data-com-libelle') || cle, texte: texte }) })
        .then(function (r) { return r.json(); }).then(function (r) {
          btn.disabled = false;
          if (r.erreur) { msg.textContent = '❌ ' + r.erreur; return; }
          garderBrouillon(cle, '');
          var lib = z.getAttribute('data-com-libelle') || '';
          msg.textContent = '✅ Merci ! Ta fiche unique' + (lib ? ' sur ' + lib : '') + ' attend la validation de Bruno. Elle est reprise partout où ce cheval était sélectionné, et après validation tu seras payé pour chaque chose.';
          marquerCible(cle, 'attente');
          var bg2 = z.querySelector('[data-com-badge]');
          if (bg2) bg2.outerHTML = badge({ statut: 'attente' }, true, true);
          btn.textContent = 'Corriger mon commentaire';
          var liste = z.querySelector('[data-com-liste]');
          if (r.commentaire) {
            var ancien = liste.querySelector('[data-com-id="' + r.commentaire.id + '"]');
            if (ancien) ancien.outerHTML = ligne(r.commentaire);
            else { if (liste.querySelector('p')) liste.innerHTML = ''; liste.insertAdjacentHTML('beforeend', ligne(r.commentaire)); }
          }
        }).catch(function () { btn.disabled = false; msg.textContent = 'Envoi impossible, réessaie.'; });
    });
  }
  return { monter: monter, marquerCible: marquerCible };
})();
