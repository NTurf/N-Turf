// Chat flottant : une bulle 💬 sur toutes les pages, une fenêtre de chat qui reste ouverte d'une page à l'autre
(function () {
  if (window.NTURF_CHATFLOT) return; window.NTURF_CHATFLOT = 1;
  var LS = { get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  // 20/12/2026 (Bruno) : dans le monde Racing Life, la bulle ouvre le tchat Racing Life (réservé aux joueurs inscrits),
  // et lui seul ; ailleurs, le tchat N-TURF habituel. Les deux ne se mélangent jamais.
  var TM = location.hostname === 'racing-life.n-turf.net' || /^\/((mon-)?ecurie|racing-life|tchat-manager|concours-manager|fil-manager|cheval-du-jour|montes|palefrenier-manager|garcon-voyage-manager|entraineur-manager|metiers-manager|eleveur-manager|reportage-manager|podiums-manager|reglements-manager|mes-commentaires)(\.html)?$/.test(location.pathname), CTX = TM ? '&ctx=manager' : '', KO = TM ? 'nt_flot_m' : 'nt_flot';
  var salon0 = TM ? 'manager' : LS.get('nt_salon', 'general'); if (!TM && salon0 === 'manager') salon0 = 'general';
  var FERME = false;
  var S = { salon: salon0, ouvert: LS.get(KO, '0') === '1', dernier: 0, msgs: {}, ordre: [], moi: null, salons: null, enCours: false, rep: null };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var heure = function (t) { var d = new Date(t); return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };

  if (TM && !document.getElementById('cfTmCss')) { var st = document.createElement('style'); st.id = 'cfTmCss';
    st.textContent = '.cf-bulle.cf-tm{background:linear-gradient(135deg,#1F3A24,#1E4D2E)!important;border:2px solid #B8892A}.cf-fen.cf-tm{border:1.5px solid #1E4D2E!important;color:#1F3A24}.cf-tm .cf-tete{background:linear-gradient(135deg,#1F3A24,#1E4D2E)!important;border-bottom:3px solid #B8892A}.cf-tm .cf-titre{color:#FFD979}.cf-tm .cf-fil{background:#EFF4EA!important}.cf-tm .cf-fil .cm{background:#fff!important;border-color:#B9CDB4!important;color:#1F3A24}.cf-tm .cf-fil .cm.moi{background:#C9DCC2!important}.cf-tm .cf-fil .ct b{color:#1E4D2E!important}.cf-tm .cf-fil .ct b.modo{color:#d8232f!important}.cf-tm .crep{color:#1E4D2E!important}.cf-tm .cq{border-left-color:#1E4D2E!important;background:#EFF4EA!important}.cf-tm .repbar{border-left-color:#1E4D2E!important;background:#EFF4EA!important;color:#1F3A24}.cf-tm .cf-env{border-color:#B9CDB4!important;background:#fff}.cf-tm .cf-env textarea{border:1px solid #1E4D2E!important;color:#1F3A24;background:#fff}.cf-tm .cf-env .btn{background:#1E4D2E!important;color:#fff!important;border:1px solid #B8892A!important}.cf-fen .cf-ecu{color:#B8892A!important;font-weight:700}'; document.head.appendChild(st); }
  var bulle = document.createElement('button');
  bulle.type = 'button'; bulle.className = 'cf-bulle'; bulle.setAttribute('aria-label', 'Ouvrir le tchat');
  bulle.innerHTML = '💬<span class="cf-nb" hidden></span>';
  var fen = document.createElement('div');
  fen.className = 'cf-fen'; fen.hidden = true;
  fen.innerHTML = '<div class="cf-tete"><span class="cf-titre">Tchat N-TURF</span><select class="cf-sal" aria-label="Salon" hidden></select><a href="/chat.html" class="cf-grand" title="Ouvrir la page Tchat">⤢</a><button type="button" class="cf-red" aria-label="Réduire">–</button></div>' +
    '' + (TM ? '' : '<a href="/tchat-manager.html" style="display:block;padding:6px 10px;background:#1F3A24;color:#FFD979;font-size:13px;font-weight:700;text-decoration:none">🐎 Joueur de Racing Life ? Votre tchat est ici ›</a>') + '<div class="cf-fil"><p class="empty">Chargement…</p></div>' +
    '<div class="repbar" hidden style="margin:0 8px"><span></span><button type="button" aria-label="Annuler la réponse">✕</button></div><form class="cf-env"><textarea rows="1" maxlength="500" placeholder="Ton message…"></textarea><button type="submit" class="btn">Envoyer</button></form><p class="cf-msg"></p>';
  if (TM) { fen.classList.add('cf-tm'); bulle.classList.add('cf-tm'); bulle.hidden = true; fen.querySelector('.cf-titre').textContent = 'Tchat Racing Life'; fen.querySelector('.cf-grand').href = '/tchat-manager.html'; fen.querySelector('.cf-grand').title = 'Ouvrir la page du tchat Racing Life'; fen.querySelector('textarea').placeholder = 'Ton message aux autres écuries…'; }
  document.body.appendChild(fen); document.body.appendChild(bulle);
  var fil0 = fen.querySelector('.cf-fil'); fil0.parentNode.insertBefore(fen.querySelector('.repbar'), fil0); fil0.parentNode.insertBefore(fen.querySelector('.cf-env'), fil0); fen.querySelector('.cf-env').style.cssText = 'border-top:0;border-bottom:1px solid var(--line)';
  var rb = fen.querySelector('.repbar'), titre = fen.querySelector('.cf-titre'), fil = fen.querySelector('.cf-fil'), txt = fen.querySelector('textarea'), sel = fen.querySelector('.cf-sal'), info = fen.querySelector('.cf-msg');

  function enBas() { return fil.scrollTop < 60; } // 20/12/2026 : les plus récents en haut
  function nonLus() {
    var lu = +LS.get('nt_flot_lu_' + S.salon, '0'), n = 0;
    S.ordre.forEach(function (id) { var m = S.msgs[id]; if (id > lu && !m.supprime && (!S.moi || m.uid !== S.moi.id)) n++; });
    var b = bulle.querySelector('.cf-nb'); b.textContent = n > 9 ? '9+' : n; b.hidden = !n || S.ouvert;
  }
  function marquerLu() { if (S.dernier) LS.set('nt_flot_lu_' + S.salon, S.dernier); nonLus(); }
  function dessiner(bas) {
    var garder = bas || enBas();
    var vis = S.ordre.filter(function (id) { return !S.msgs[id].supprime; });
    fil.innerHTML = vis.length ? vis.slice().reverse().map(function (id) {
      var m = S.msgs[id];
      var cit = m.rep ? '<span class="cq" data-vers="' + m.rep.id + '">↩ ' + (m.rep.sup ? '<i>message retiré</i>' : '<b>' + esc(m.rep.pseudo) + '</b> ' + esc(m.rep.texte)) + '</span>' : '';
      return '<div class="cm' + (S.moi && m.uid === S.moi.id ? ' moi' : '') + '" id="cf' + id + '" data-id="' + id + '"><div class="ct"><a class="pslink" href="/fiche.html?p=' + encodeURIComponent(m.pseudo) + '" onclick="event.stopPropagation()"><b class="' + (m.modo ? 'modo' : '') + '">' + esc(m.pseudo) + '</b></a>' + (m.ecurie ? ' <small class="cf-ecu">' + esc(m.ecurie) + '</small>' : '') + ' <small>' + heure(m.cree) + '</small><button type="button" class="crep" data-r="' + id + '">↩ Répondre</button></div>' + cit + '<div>' + (m.admin ? liens(esc(m.texte)) : esc(m.texte)) + '</div></div>';
    }).join('') : '<p class="empty">Pas encore de message dans ce salon.</p>';
    if (garder) fil.scrollTop = 0;
  }
  function charger(premier) {
    if (S.enCours) return; S.enCours = true;
    fetch('/api/chat/messages?salon=' + S.salon + '&apres=' + S.dernier + CTX, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        // pas inscrit à Racing Life : aucune bulle dans ce monde
        if (d.ferme) { FERME = true; bulle.remove(); fen.remove(); return; }
        if (TM && !S.vu) { S.vu = 1; if (S.ouvert) fen.hidden = false; else bulle.hidden = false; }
        S.moi = d.moi;
        if (!S.salons) { S.salons = d.salons; if (TM && !d.salons.manager) { FERME = true; bulle.remove(); fen.remove(); return; } if (!TM && !d.salons[S.salon]) S.salon = 'general'; var plus = Object.keys(d.salons).length > 1; sel.hidden = TM || !plus; titre.hidden = !TM && plus; sel.innerHTML = Object.keys(d.salons).map(function (k) { return '<option value="' + k + '"' + (k === S.salon ? ' selected' : '') + '>' + esc(d.salons[k]) + '</option>'; }).join(''); }
        var neuf = false;
        d.messages.forEach(function (m) { if (!S.msgs[m.id]) { S.ordre.push(m.id); neuf = true; } S.msgs[m.id] = m; if (m.id > S.dernier) S.dernier = m.id; });
        (d.supprimes || []).forEach(function (id) { if (S.msgs[id] && !S.msgs[id].supprime) { S.msgs[id].supprime = 1; neuf = true; } });
        if (premier && !LS.get('nt_flot_lu_' + S.salon, '')) marquerLu();
        if (S.ouvert && (neuf || premier)) { dessiner(premier); marquerLu(); } else nonLus();
      }).catch(function () {}).then(function () { S.enCours = false; });
  }
  function ouvrir(o) {
    if (FERME) return;
    S.ouvert = o; LS.set(KO, o ? '1' : '0');
    fen.hidden = !o; bulle.hidden = o;
    if (o) { dessiner(true); marquerLu(); charger(); }
    nonLus();
  }
  bulle.onclick = function () { ouvrir(true); };
  fen.querySelector('.cf-red').onclick = function () { ouvrir(false); };
  sel.onchange = function () { if (TM) { sel.value = 'manager'; return; } finRep(); S.salon = sel.value === 'manager' ? 'general' : sel.value; LS.set('nt_salon', S.salon); S.dernier = 0; S.msgs = {}; S.ordre = []; fil.innerHTML = '<p class="empty">Chargement…</p>'; charger(true); };
  txt.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(min-width:700px)').matches) { e.preventDefault(); fen.querySelector('form').requestSubmit(); } });
  // liens cliquables : seulement dans les messages de l'administrateur (07/12/2026)
  function liens(h){ return h.replace(/(https?:\/\/[^\s<]+|www\.[^\s<]+|n-turf\.net[^\s<]*)/gi, function(u){ var t = u.replace(/[.,;:!?)]+$/, ''), r = u.slice(t.length), href = /^https?:/i.test(t) ? t : 'https://' + t; return '<a href="' + href + '" target="_blank" rel="noopener nofollow" onclick="event.stopPropagation()">' + t + '</a>' + r; }); }
  function repondre(id) { var m = S.msgs[id]; if (!m || m.supprime) return; S.rep = id; rb.querySelector('span').innerHTML = '↩ Réponse à <b>' + esc(m.pseudo) + '</b> : ' + esc(m.texte.slice(0, 60)); rb.hidden = false; txt.focus(); }
  function finRep() { S.rep = null; rb.hidden = true; }
  rb.querySelector('button').onclick = finRep;
  fen.querySelector('form').onsubmit = function (e) {
    e.preventDefault();
    var t = txt.value.trim(); if (!t) return;
    var bt = fen.querySelector('form button'); bt.disabled = true;
    fetch('/api/chat/messages', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ salon: S.salon, texte: t, reponse: S.rep, ctx: TM ? 'manager' : '' }) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (x) { if (x.ok) { finRep(); txt.value = ''; info.textContent = ''; charger(); setTimeout(function () { fil.scrollTop = 0; }, 400); } else info.textContent = x.d.erreur || 'Erreur.'; })
      .catch(function () { info.textContent = 'Connexion impossible, réessaie.'; })
      .then(function () { bt.disabled = false; });
  };
  // Appui sur un message : signaler, ou supprimer / bannir pour les modérateurs
  fil.addEventListener('click', function (e) {
    var rp = e.target.closest('.crep'); if (rp) { e.stopPropagation(); return repondre(+rp.getAttribute('data-r')); }
    var cq = e.target.closest('.cq'); if (cq) { var x = document.getElementById('cf' + cq.getAttribute('data-vers')); if (x) { x.scrollIntoView({ block: 'center' }); x.classList.add('flash'); setTimeout(function () { x.classList.remove('flash'); }, 1500); } return; }
    var el = e.target.closest('.cm'); if (!el) return;
    var id = +el.getAttribute('data-id'), m = S.msgs[id]; if (!m || !S.moi) return;
    var vieux = fen.querySelector('.cf-menu'); if (vieux) { vieux.remove(); return; }
    var b = [];
    if (m.uid !== S.moi.id) b.push(['signaler', 'Signaler']);
    if (S.moi.modo) { b.push(['supprimer', 'Supprimer']); if (m.uid !== S.moi.id) b.push(['bannir', 'Bannir ' + m.pseudo]); }
    if (!b.length) return;
    var d = document.createElement('div'); d.className = 'cf-menu cmenu';
    d.innerHTML = b.map(function (x) { return '<button type="button" data-a="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('');
    el.appendChild(d);
    d.querySelectorAll('button').forEach(function (x) {
      x.onclick = function (ev) {
        ev.stopPropagation();
        var a = x.getAttribute('data-a');
        fetch('/api/chat/action', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: a, id: id }) })
          .then(function (r) { return r.json(); }).then(function (r) {
            info.textContent = r.ok ? (a === 'signaler' ? 'Message signalé aux modérateurs.' : 'C\'est fait.') : (r.erreur || 'Erreur.');
            if (r.ok && a !== 'signaler') { m.supprime = 1; if (a === 'bannir') S.ordre.forEach(function (i) { if (S.msgs[i].uid === m.uid) S.msgs[i].supprime = 1; }); dessiner(); }
          });
        d.remove();
      };
    });
  });

  // un lien « Le tchat Racing Life » du menu ouvre la fenêtre
  window.NT_TCHAT_OUVRIR = function () { ouvrir(true); };
  ouvrir(S.ouvert);
  if (TM && !S.vu) { bulle.hidden = true; fen.hidden = true; } // rien n'apparaît avant que l'accès soit vérifié
  charger(true);
  setInterval(function () { if ((window.NT_ACTIF ? NT_ACTIF() : !document.hidden) && S.ouvert) charger(); }, 12000);
  setInterval(function () { if ((window.NT_ACTIF ? NT_ACTIF() : !document.hidden) && !S.ouvert) charger(); }, 180000);
})();
