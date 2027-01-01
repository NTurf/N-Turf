// L'ancienne adresse n-turf.pages.dev renvoie vers n-turf.net (les pages du site ne passent plus par le serveur, pour ne pas épuiser le quota gratuit de Cloudflare)
if (location.hostname === 'n-turf.pages.dev') location.replace('https://n-turf.net' + location.pathname + location.search + location.hash);
// Ordinateur : Chrome envoie les liens vers une application installée dans sa fenêtre
// d'application. Pour Racing Life, le lien doit rester dans le navigateur : on ouvre
// donc un onglet ordinaire du navigateur (contexte auxiliaire, non capturé par Chrome),
// uniquement sur ordinateur. Sur téléphone, le lien direct est inchangé.
document.addEventListener('click', function(e){
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  var a = e.target && e.target.closest ? e.target.closest('a[href^="https://racing-life.n-turf.net/"]') : null;
  if (a && location.hostname !== 'racing-life.n-turf.net') { var u=new URL(a.href); if(u.pathname==='/'||u.pathname===''){u.pathname='/mon-ecurie.html';u.search='?de=nturf';u.hash='#chevaux';a.href=u.href;} }
  if (!window.matchMedia('(min-width: 901px) and (pointer: fine)').matches) return;
  if (!a || location.hostname === 'racing-life.n-turf.net') return;
  e.preventDefault();
  var onglet = window.open(a.href, '_blank');
  if (!onglet) location.href = a.href;
}, true);
// Économie du quota gratuit Cloudflare : les rafraîchissements automatiques s'arrêtent quand l'onglet est caché
// ou que personne n'a touché la page depuis 30 minutes (page oubliée ouverte) ; ils repartent au premier geste.
(function(){
  var geste = Date.now();
  ['pointerdown','keydown','scroll','touchstart','mousemove'].forEach(function(e){ window.addEventListener(e, function(){ geste = Date.now(); }, {passive:true}); });
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) geste = Date.now(); });
  window.NT_ACTIF = function(){ return !document.hidden && Date.now() - geste < 30 * 60000; };
})();
// Économie des appels au serveur (04/12/2026 : le plafond gratuit de 100 000 appels par jour a été atteint) :
// les informations communes à toutes les pages (bandeau, créateurs en live, médailles, messages, membres en ligne,
// départs) sont gardées quelques minutes dans le navigateur et ne sont pas redemandées à chaque page.
window.NTC = function(url, ttl, opts, suffixe){
  var k = 'ntc:' + url + (suffixe || '');
  try { var c = JSON.parse(localStorage.getItem(k) || 'null'); if (c && Date.now() - c.t < ttl * 1000) return Promise.resolve(c.d); } catch (e) {}
  return fetch(url, opts || {}).then(function(r){ if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function(d){
    try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), d: d })); } catch (e) {}
    return d;
  });
};
window.NTC_VIDER = function(){ try { Object.keys(localStorage).forEach(function(k){ if (k.indexOf('ntc:') === 0) localStorage.removeItem(k); }); } catch (e) {} };
// Fiche d'un cheval / d'un pro ouverte dans une fenêtre par-dessus la page (06/12/2026) : la page elle-même est alors « encadrée »
window.NT_POPUP = (function(){ try { return window.self !== window.top; } catch (e) { return true; } })();
// Modification Racing Life du nouvel an : les textes des permis et des primes ne basculent
// qu'à partir du 01/01/2027 à 00 h 01 (Paris), en même temps que le bonus de fin d'année.
(function(){
  function basculer(){
    if (Date.now() < Date.parse('2027-01-01T00:01:00+01:00')) return;
    document.querySelectorAll('.nt-seuil-permis').forEach(function(e){ e.textContent = '150 000'; });
    document.querySelectorAll('.nt-reglement-permis').forEach(function(e){ e.textContent = 'RÈGLEMENT · 1ER JANVIER 2027'; });
    document.querySelectorAll('.nt-limite-droits').forEach(function(e){
      e.innerHTML = '<b>Limite par paliers</b> : 5 chevaux en droits d\'éleveur au départ, sans plafond de gains pour les acheter. ' +
        'Quand votre fortune globale atteint <b>150 000 fers</b>, vous pouvez passer à <b>8 chevaux</b> ; à <b>300 000 fers</b>, <b>12 chevaux</b> ; ' +
        'à <b>500 000 fers</b>, <b>16 chevaux</b> ; à <b>1 000 000 de fers</b>, <b>20 chevaux</b>.';
    });
    document.querySelectorAll('.nt-preparation-permis').forEach(function(e){
      e.innerHTML = '<b>En préparation</b> : les montants (création, fonctionnement et agrandissement du centre, accueil des chevaux extérieurs) seront fixés avant l\'ouverture du permis.';
    });
    var meta = document.querySelector('meta[name="description"]');
    if (meta && /permis d'entraîner et d'élever/.test(meta.content)) {
      meta.content = "Racing Life : le règlement des permis d'entraîner et d'élever (150 000 de fers de fortune) et des droits d'éleveur, ouverts à tous.";
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', basculer); else basculer();
})();
// Pages qui existent dans chaque langue (adresses /sv/ /fi/ /no/ /da/), à garder identique à tools/langues.py
window.NT_PAGES_LANGUES = ['', 'acteurs', 'eleveurs', 'entraineurs', 'ecuries', 'hippodromes', 'fiche-hippodrome', 'concours', 'inscription', 'rejoindre', 'ticket-du-jour', 'installer', 'contact', 'plan', 'confidentialite', 'metiers', 'chevaux', 'cheval', 'famille', 'etalons', 'etalon', 'croisement', 'engagements', 'ecoles', 'qualifications', 'cheval-it', 'jockeys', 'pro', 'fiche-acteur', 'annonces', 'annonce', 'mentions-legales'];
// Adresse d'une page dans une langue (null si la page n'a pas de version par langue)
window.NT_ADRESSE_LANGUE = function(l, chemin){
  var st = String(chemin || '/').replace(/^\//, '').replace(/\.html$/, '').replace(/^index$/, '');
  if (NT_PAGES_LANGUES.indexOf(st) < 0) return null;
  return (l && l !== 'fr' ? '/' + l : '') + '/' + st;
};
// Sur une page /fi/… : les liens vers les pages traduites restent dans la même langue
window.NT_RELIER = function(racine){
  if (!racine || !window.NT_LANG_URL) return;
  racine.querySelectorAll('a[href^="/"]').forEach(function(a){
    var h = a.getAttribute('href'); if (/^\/(sv|fi|no|da)(\/|$)/.test(h) || /^\/\//.test(h)) return;
    var m = h.match(/^([^?#]*)(.*)$/), c = NT_ADRESSE_LANGUE(NT_LANG_URL, m[1]);
    if (c) a.setAttribute('href', c + m[2]);
  });
};
// Langue et pays (05/12/2026) : 🇫🇷 Français / 🇸🇪 Svenska / 🇫🇮 Suomi pour tout le site ; pays de l'annuaire des Coulisses des Courses (France / Suède / Finlande).
// Les deux se choisissent séparément (un Suédois peut lire l'annuaire français en suédois) et sont gardés dans le navigateur.
(function(){
  var q = new URLSearchParams(location.search), L = 'fr', P = 'FR';
  // Adresses par langue (06/12/2026, référencement Google) : n-turf.net/fi/, /sv/, /no/, /da/ = même page, langue imposée
  var PFX = (location.pathname.match(/^\/(sv|fi|no|da)(?=\/|$)/) || [])[1] || '';
  window.NT_LANG_URL = PFX;
  window.NT_CHEMIN = location.pathname.replace(/^\/(sv|fi|no|da)(?=\/|$)/, '') || '/';
  try {
    if (PFX) localStorage.setItem('nt_lang', PFX);
    if (q.get('lang')) localStorage.setItem('nt_lang', /^(sv|fi|no|da)$/.test(q.get('lang')) ? q.get('lang') : 'fr');
    if (q.get('pays')) localStorage.setItem('nt_pays', /^(SE|FI|NO|DK|BE|DE|NL|HK|IT)$/.test(q.get('pays').toUpperCase()) ? q.get('pays').toUpperCase() : 'FR');
    // Première visite (aucun choix enregistré) : langue du téléphone ou de l'ordinateur — suédois → sv, finnois → fi, sinon français
    if (!localStorage.getItem('nt_lang')) {
      var nav = [].concat(navigator.languages || [], navigator.language || []).map(function(x){ return String(x).toLowerCase(); });
      var auto = 'fr';
      for (var i = 0; i < nav.length; i++) { var c = nav[i].slice(0, 2); if (c === 'nb' || c === 'nn') c = 'no'; if (c === 'fr') break; if (/^(sv|fi|no|da)$/.test(c)) { auto = c; break; } }
      localStorage.setItem('nt_lang', auto);
    }
    L = /^(sv|fi|no|da)$/.test(localStorage.getItem('nt_lang') || '') ? localStorage.getItem('nt_lang') : 'fr';
    // pays de l'annuaire : à la première visite, celui de la langue (un Suédois arrive sur l'annuaire suédois)
    if (!localStorage.getItem('nt_pays') && L !== 'fr') localStorage.setItem('nt_pays', { sv: 'SE', fi: 'FI', no: 'NO', da: 'DK' }[L]);
    P = /^(SE|FI|NO|DK|BE|DE|NL|HK|IT)$/.test(localStorage.getItem('nt_pays') || '') ? localStorage.getItem('nt_pays') : 'FR';
  } catch (e) {}
  window.NT_LANG = L; window.NT_PAYS = P;
  // 06/12/2026 : sur le téléphone de Bruno (site en plein écran, sans barre d'adresse), le navigateur « retraduisait »
  // le français en français (« Deux regards » → « Deux salutations »). Pour un lecteur français sur une page française,
  // on interdit la traduction automatique ; un étranger sur une page française garde la traduction de son navigateur.
  try {
    if (L === 'fr' && /^fr/i.test(navigator.language || '')) {
      document.documentElement.setAttribute('translate', 'no'); document.documentElement.classList.add('notranslate');
      var mg = document.createElement('meta'); mg.name = 'google'; mg.content = 'notranslate'; document.head.appendChild(mg);
    }
  } catch (e) {}
  // Drapeaux en image (05/12/2026) : les drapeaux emoji ne s'affichent pas sous Windows (on y voit « FR », « SE »)
  var DRAPI = { IT: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%203%202%22%3E%3Crect%20width%3D%221%22%20height%3D%222%22%20fill%3D%22%23009246%22%2F%3E%3Crect%20x%3D%221%22%20width%3D%221%22%20height%3D%222%22%20fill%3D%22%23fff%22%2F%3E%3Crect%20x%3D%222%22%20width%3D%221%22%20height%3D%222%22%20fill%3D%22%23CE2B37%22%2F%3E%3C%2Fsvg%3E', HK: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%22-1.5%20-1%203%202%22%3E%3Crect%20x%3D%22-1.5%22%20y%3D%22-1%22%20width%3D%223%22%20height%3D%222%22%20fill%3D%22%23DE2910%22%2F%3E%3Cellipse%20cx%3D%220%22%20cy%3D%22-0.38%22%20rx%3D%220.15%22%20ry%3D%220.34%22%20fill%3D%22%23fff%22%20transform%3D%22rotate%280%29%22%2F%3E%3Cellipse%20cx%3D%220%22%20cy%3D%22-0.38%22%20rx%3D%220.15%22%20ry%3D%220.34%22%20fill%3D%22%23fff%22%20transform%3D%22rotate%2872%29%22%2F%3E%3Cellipse%20cx%3D%220%22%20cy%3D%22-0.38%22%20rx%3D%220.15%22%20ry%3D%220.34%22%20fill%3D%22%23fff%22%20transform%3D%22rotate%28144%29%22%2F%3E%3Cellipse%20cx%3D%220%22%20cy%3D%22-0.38%22%20rx%3D%220.15%22%20ry%3D%220.34%22%20fill%3D%22%23fff%22%20transform%3D%22rotate%28216%29%22%2F%3E%3Cellipse%20cx%3D%220%22%20cy%3D%22-0.38%22%20rx%3D%220.15%22%20ry%3D%220.34%22%20fill%3D%22%23fff%22%20transform%3D%22rotate%28288%29%22%2F%3E%3C%2Fsvg%3E', DE: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%205%203%22%3E%3Crect%20width%3D%225%22%20height%3D%221%22%20fill%3D%22%23000%22%2F%3E%3Crect%20y%3D%221%22%20width%3D%225%22%20height%3D%221%22%20fill%3D%22%23DD0000%22%2F%3E%3Crect%20y%3D%222%22%20width%3D%225%22%20height%3D%221%22%20fill%3D%22%23FFCE00%22%2F%3E%3C%2Fsvg%3E', NL: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%205%203%22%3E%3Crect%20width%3D%225%22%20height%3D%221%22%20fill%3D%22%23AE1C28%22%2F%3E%3Crect%20y%3D%221%22%20width%3D%225%22%20height%3D%221%22%20fill%3D%22%23fff%22%2F%3E%3Crect%20y%3D%222%22%20width%3D%225%22%20height%3D%221%22%20fill%3D%22%2321468B%22%2F%3E%3C%2Fsvg%3E', BE: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%203%202%22%3E%3Crect%20width%3D%221%22%20height%3D%222%22%20fill%3D%22%23000%22%2F%3E%3Crect%20x%3D%221%22%20width%3D%221%22%20height%3D%222%22%20fill%3D%22%23FDDA24%22%2F%3E%3Crect%20x%3D%222%22%20width%3D%221%22%20height%3D%222%22%20fill%3D%22%23EF3340%22%2F%3E%3C%2Fsvg%3E', FR: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%203%202%22%3E%3Crect%20width%3D%221%22%20height%3D%222%22%20fill%3D%22%230055A4%22%2F%3E%3Crect%20x%3D%221%22%20width%3D%221%22%20height%3D%222%22%20fill%3D%22%23fff%22%2F%3E%3Crect%20x%3D%222%22%20width%3D%221%22%20height%3D%222%22%20fill%3D%22%23EF4135%22%2F%3E%3C%2Fsvg%3E', SE: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2016%2010%22%3E%3Crect%20width%3D%2216%22%20height%3D%2210%22%20fill%3D%22%23006AA7%22%2F%3E%3Crect%20x%3D%225%22%20width%3D%222%22%20height%3D%2210%22%20fill%3D%22%23FECC00%22%2F%3E%3Crect%20y%3D%224%22%20width%3D%2216%22%20height%3D%222%22%20fill%3D%22%23FECC00%22%2F%3E%3C%2Fsvg%3E', FI: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2018%2011%22%3E%3Crect%20width%3D%2218%22%20height%3D%2211%22%20fill%3D%22%23fff%22%2F%3E%3Crect%20x%3D%225%22%20width%3D%223%22%20height%3D%2211%22%20fill%3D%22%23002F6C%22%2F%3E%3Crect%20y%3D%224%22%20width%3D%2218%22%20height%3D%223%22%20fill%3D%22%23002F6C%22%2F%3E%3C%2Fsvg%3E', NO: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2022%2016%22%3E%3Crect%20width%3D%2222%22%20height%3D%2216%22%20fill%3D%22%23BA0C2F%22%2F%3E%3Crect%20x%3D%226%22%20width%3D%224%22%20height%3D%2216%22%20fill%3D%22%23fff%22%2F%3E%3Crect%20y%3D%226%22%20width%3D%2222%22%20height%3D%224%22%20fill%3D%22%23fff%22%2F%3E%3Crect%20x%3D%227%22%20width%3D%222%22%20height%3D%2216%22%20fill%3D%22%2300205B%22%2F%3E%3Crect%20y%3D%227%22%20width%3D%2222%22%20height%3D%222%22%20fill%3D%22%2300205B%22%2F%3E%3C%2Fsvg%3E', DK: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2037%2028%22%3E%3Crect%20width%3D%2237%22%20height%3D%2228%22%20fill%3D%22%23C8102E%22%2F%3E%3Crect%20x%3D%2212%22%20width%3D%224%22%20height%3D%2228%22%20fill%3D%22%23fff%22%2F%3E%3Crect%20y%3D%2212%22%20width%3D%2237%22%20height%3D%224%22%20fill%3D%22%23fff%22%2F%3E%3C%2Fsvg%3E' };
  // Cloche 🔔 des chevaux (19/12/2026) : une touche = être prévenu quand ce cheval court (courses françaises) ; rouge = suivi
  (function(){
    var CIV = /^(m|mm|mme|mmes|mlle|mr|mrs|ms|dr|sr|sra)$/;
    var cle = function(n){ return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(function(w){ return w && !CIV.test(w); }).join(''); };
    var SUIVIS = null, COURENT = {}, attente = null;
    // cloche dessinée (et non l'émoji, qui reste en couleur sur certains téléphones) : grise et vide = pas suivi, rouge et pleine = suivi
    var CL_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path stroke-linejoin="round" d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/></svg>';
    var st = document.createElement('style');
    st.textContent = '.ntcl{border:0;background:none;cursor:pointer;line-height:0;padding:3px 4px;margin-left:4px;vertical-align:middle;color:#B5BFCD}.ntcl svg{width:17px;height:17px;display:block}.ntcl svg path{fill:none;stroke:currentColor;stroke-width:2}.ntcl.on{color:#1E5BB5}.ntcl.on svg path{fill:#DCE7F7}.ntcl.court{color:#d62828}.ntcl.court svg path{fill:#d62828}.ntcl:focus-visible{outline:2px solid #1E5BB5;border-radius:4px}' +
      '.ntclb{position:absolute;z-index:9998;background:#0D1E3D;color:#fff;border-radius:10px;padding:9px 30px 9px 12px;font:600 14px Barlow,Arial,sans-serif;max-width:260px;box-shadow:0 4px 14px rgba(0,0,0,.25)}.ntclb:before{content:"";position:absolute;top:-7px;left:14px;border:7px solid transparent;border-top:0;border-bottom-color:#0D1E3D}.ntclb button{position:absolute;top:4px;right:6px;background:none;border:0;color:#fff;font-size:17px;cursor:pointer}';
    document.head.appendChild(st);
    // cloche de l'en-tête : grise sans alerte, rouge s'il y a du nouveau (la veille ou le jour de la course)
    window.NT_CLOCHE_SVG = function(n){ return '<svg viewBox="0 0 24 24" aria-hidden="true" style="width:19px;height:19px;vertical-align:-3px"><path stroke-linejoin="round" stroke-width="2" stroke="' + (n ? '#d62828' : '#8E9AAD') + '" fill="' + (n ? '#d62828' : 'none') + '" d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/></svg>'; };
    window.NT_CLOCHE = function(nom){ var on = SUIVIS && SUIVIS[cle(nom)]; return '<button type="button" class="ntcl' + (on ? ' on' : '') + '" data-cl="' + String(nom).replace(/"/g, '&quot;') + '" title="' + (on ? 'Suivi : vous serez prévenu quand il court' : 'Être prévenu quand il court') + '" aria-label="Alerte pour ' + String(nom).replace(/"/g, '&quot;') + '">' + CL_SVG + '</button>'; };
    function peindre(){
      var B = document.querySelectorAll('.ntcl'); if (!B.length) return;
      Array.prototype.forEach.call(B, function(b){ var k = cle(b.getAttribute('data-cl')), on = !!(SUIVIS && SUIVIS[k]), court = on && !!COURENT[k];
        b.classList.toggle('on', on); b.classList.toggle('court', court);
        b.title = court ? 'Il court aujourd\'hui ou demain : voir Mes alertes' : on ? 'Suivi : la cloche passera au rouge la veille de sa course' : 'Être prévenu quand il court'; });
      try { if (!localStorage.getItem('nt_cloche_aide') && !document.querySelector('.ntclb')) {
        var b0 = B[0], r = b0.getBoundingClientRect(); if (!r.width) return;
        var d = document.createElement('div'); d.className = 'ntclb'; d.innerHTML = 'Touchez la cloche d\'un cheval pour le suivre (elle devient bleue). La veille de sa course, elle passe au rouge et N-TURF vous prévient. Retrouvez tout dans <a href="/alertes.html" style="color:#9cc3ff">Mes alertes</a>.<button type="button" aria-label="Fermer">×</button>';
        d.style.top = (r.bottom + window.scrollY + 8) + 'px'; d.style.left = Math.max(8, Math.min(r.left + window.scrollX - 10, document.documentElement.clientWidth - 270)) + 'px';
        document.body.appendChild(d); d.querySelector('button').onclick = function(){ d.remove(); };
        localStorage.setItem('nt_cloche_aide', '1');
      } } catch (x) {}
    }
    function charger(){
      if (attente) return attente;
      attente = fetch('/api/alertes?chevaux=1', { cache: 'no-store', credentials: 'same-origin' }).then(function(r){ return r.json(); }).then(function(d){
        SUIVIS = {}; COURENT = {}; if (d && d.chevaux) d.chevaux.forEach(function(k){ SUIVIS[k] = 1; }); if (d && d.courent) d.courent.forEach(function(k){ COURENT[k] = 1; }); if (d && d.connecte === false) SUIVIS.__visiteur = 1; peindre();
      }).catch(function(){ SUIVIS = {}; });
      return attente;
    }
    // les listes de partants se redessinent souvent : on repeint les cloches à chaque changement de la page
    var t = null;
    new MutationObserver(function(){ if (t) return; t = setTimeout(function(){ t = null; if (document.querySelector('.ntcl')) { if (SUIVIS) peindre(); else charger(); } }, 150); })
      .observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('click', function(ev){
      var b = ev.target.closest && ev.target.closest('.ntcl'); if (!b) return;
      ev.preventDefault(); ev.stopPropagation();
      var nom = b.getAttribute('data-cl');
      if (SUIVIS && SUIVIS.__visiteur) { location.href = '/alertes.html'; return; }
      b.disabled = true;
      fetch('/api/alertes', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ action: 'basculer', nom: nom }) })
        .then(function(r){ return r.json(); }).then(function(r){
          b.disabled = false;
          if (r.erreur) { if (/Connectez/.test(r.erreur)) location.href = '/alertes.html'; else alert(r.erreur); return; }
          SUIVIS = SUIVIS || {}; if (r.suivi) SUIVIS[cle(nom)] = 1; else delete SUIVIS[cle(nom)];
          if (r.suivi) { attente = null; charger(); }
          var x = document.querySelector('.ntclb'); if (x) x.remove();
          peindre();
        }).catch(function(){ b.disabled = false; });
    }, true);
  })();
  window.NT_DRAP = function(c){ return DRAPI[c] ? '<img class="drap" src="' + DRAPI[c] + '" alt="' + c + '">' : ''; };
})();
// En-tête et pied de page communs à toutes les pages
// Nom d'un cheval : lien vers sa fiche (05/12/2026). pays : FR par défaut ; d : 'Trot' ou 'Galop' si on le sait
window.lienCheval = function(nom, pays, d){
  var n = String(nom == null ? '' : nom), e = n.replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; });
  if (!n.trim()) return e;
  return '<a class="lch" href="/cheval.html?nom=' + encodeURIComponent(n.trim()) + '&pays=' + (pays || 'FR') + (d ? '&d=' + d : '') + '" style="color:inherit;text-decoration:underline dotted;text-underline-offset:3px">' + e + '</a>';
};
(function(){
  var page = document.body.getAttribute('data-page') || '';
  // Barre de navigation principale
  // Deux compartiments : les Pronostics et Coulisses des Courses
  // Organigramme voulu par Bruno (04/12/2026), regroupé le 05/12/2026 : la France d'un côté, l'étranger de l'autre.
  // Le groupe du pays choisi (drapeau en haut à droite) passe en premier : un Suédois voit d'abord l'étranger.
  var FRANCE = [
    ['#h', NT_DRAP('FR') + ' <span>France</span>'],
    ['/pronostics.html#quinte', 'Pronos Quinté+'],
    ['/concours.html', 'Concours Quinté+'],
    null,
    ['/jeu.html', 'Course par course'],
    ['/analyses.html', 'Analyses'],
    null,
    ['/pronostics.html#fanny', 'Repérés Fanny'],
    ['/fiches-membres.html', 'Les pronostiqueurs'],
    null,
    ['/stats.html', 'Statistiques'],
    ['/arrivees', 'Arrivées et rapports'],
    ['/archives.html', 'Archives']
  ];
  var ETRANGER = [
    ['#h', ['BE', 'DE', 'NL', 'SE', 'FI', 'NO', 'DK', 'HK'].map(function(c){ return NT_DRAP(c); }).join('') + ' <span>À l\'étranger</span>'],
    ['/jeu-int.html', 'Course par course'],
    ['/programme.html', 'Programme international'],
    ['/stats-int.html', 'Statistiques']
  ];
  var GAZETTE = ['/gazette', '📰 La Gazette de N-TURF'];
  var TAGADADA = ['/paddock', 'Paddock'];
  // 30/12/2026 (Bruno) : Audioprono juste sous TA-GA-DADA, puis le Tchat,
  // directement accessibles dans les trois mondes, au lieu du bas du menu
  var AUDIOPRONO = ['/herve-et-patricia', '🎧 Audioprono'];
  var TCHAT = ['/chat.html', 'Tchat N-TURF'];
  var TCHAT_TM = ['/tchat-manager.html', '💬 Le tchat Racing Life'];
  var CREATEURS = ['/lives.html', 'Créateurs de contenu', 'navcrea'];
  var PRONOS = [GAZETTE, TAGADADA, AUDIOPRONO, TCHAT, CREATEURS, null]
    .concat(NT_PAYS === 'FR' ? FRANCE.concat([null], ETRANGER) : ETRANGER.concat([null], FRANCE))
    .concat([null, ['/outils.html', 'Outils'], null, ['/alertes.html', 'Mes alertes'], ['/membres.html', 'Espace membres'], ['/rejoindre.html', 'Rejoindre N-TURF']]);
  (function(){ var st = document.createElement('style'); st.textContent = '.mainnav a{font-size:15px;font-weight:600}.mainnav a.on{font-weight:600!important}.mainnav a span,.mainnav a small{font-size:inherit!important;font-weight:inherit!important}@media(max-width:700px){.mainnav a{font-size:14px}}.navh{display:flex;align-items:center;gap:3px;flex-wrap:wrap;padding:8px 14px 4px;font-family:\'Barlow Condensed\',Arial,sans-serif;font-size:13px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#1E5BB5}.navh img.drap{width:20px;height:13px;border-radius:2px}.navh span{margin-left:4px}'; document.head.appendChild(st); })();
  // pastille de l'icône de l'appli : carnets + alertes (19/12/2026)
  window.NT_BADGE = { cn: 0, al: 0, maj: function(){ var t = this.cn + this.al; try { if (navigator.setAppBadge) { if (t) navigator.setAppBadge(t); else navigator.clearAppBadge(); } } catch (x) {} } };
  var ACTEURS = [
    GAZETTE,
    TAGADADA,
    AUDIOPRONO,
    TCHAT,
    CREATEURS,
    ['/acteurs.html', 'Présentation'],
    null,
    ['/chevaux.html', 'Les chevaux'],
    ['/eleveurs.html', 'Éleveurs'],
    ['/etalons.html', 'Étalons'], ['/croisement.html', 'Croisement virtuel'], ['/engagements.html', 'Simulateur d\'engagements'],
    ['/entraineurs.html', 'Entraîneurs'],
    ['/ecuries.html', 'Écuries de propriétaires'],
    ['/jockeys.html', 'Jockeys et drivers'],
    ['/hippodromes.html', 'Hippodromes'],
    ['/qualifications.html', 'Qualifications'],
    ['/metiers.html', 'Les métiers du cheval'],
    ['/ecoles.html', 'Se former : les écoles'],
    ['/annonces.html', 'Petites annonces'],
    null,
    ['/espace-pro.html', 'Espace pro : ma page']
  ];
  var estActeurs = /^\/(espace-pro|acteurs|chevaux|cheval|famille|eleveurs|etalons|etalon|croisement|engagements|ecoles|metiers|qualifications|cheval-it|carnet|entraineurs|ecuries|jockeys|pro|ma-fiche|fiche-acteur|hippodromes|fiche-hippodrome|annonces|annonce|deposer-annonce)(\.html)?$/.test(NT_CHEMIN);
  var estAccueil = /^\/(index(\.html)?)?$/.test(NT_CHEMIN);
  // Trois mondes, trois ambiances (18/12/2026, Bruno) : Acteurs (bois, cuir, or), Pronostics (bleu N-TURF), Écurie virtuelle (herbe, crème)
  var estEcurie = /^\/((mon-)?ecurie|tchat-manager|concours-manager|fil-manager|cheval-du-jour|montes|palefrenier-manager|metiers-manager|eleveur-manager|reportage-manager|podiums-manager|reglements-manager|mes-commentaires)(\.html)?$/.test(NT_CHEMIN);
  var estRacingLifeAutonome = location.hostname === 'racing-life.n-turf.net';
  var vientDeNturf = false;
  if (estRacingLifeAutonome) { try { if (new URLSearchParams(location.search).get('de')==='nturf' || /^https:\/\/n-turf\.net\//.test(document.referrer||'')) sessionStorage.setItem('nt_de_nturf','1'); vientDeNturf = sessionStorage.getItem('nt_de_nturf')==='1'; } catch(e) {} }
  var libelleNturf = vientDeNturf ? 'Retour N-TURF' : 'Ajouter aussi N-TURF';
  if (estRacingLifeAutonome) estEcurie = true;
  // 26/12/2026 (Bruno) : la messagerie garde l'enveloppe du monde d'où l'on vient
  // (Racing Life, Coulisses des Courses ou Pronostics), onglets de gauche compris.
  var estMessages = /^\/messages(\.html)?$/.test(NT_CHEMIN);
  if (estMessages) {
    var qm = new URLSearchParams(location.search), mm = qm.get('monde'), rm = qm.get('retour');
    try {
      if (/^[eap]$/.test(mm || '')) sessionStorage.setItem('nt_monde_messages', mm);
      else mm = sessionStorage.getItem('nt_monde_messages');
      if (rm && /^\/(?!\/)/.test(rm) && !/^\/messages(\.html)?([?#]|$)/.test(rm)) sessionStorage.setItem('nt_retour_messages', rm);
      else rm = sessionStorage.getItem('nt_retour_messages');
    } catch (e) {}
    if (mm === 'e') { estEcurie = true; estActeurs = false; }
    else if (mm === 'a') { estActeurs = true; estEcurie = false; }
    else if (mm === 'p') { estEcurie = false; estActeurs = false; }
    window.NT_RETOUR_MESSAGES = (rm && /^\/(?!\/)/.test(rm) && !/^\/messages(\.html)?([?#]|$)/.test(rm)) ? rm : '';
  }
  var NT_MONDE = estEcurie ? 'e' : estActeurs ? 'a' : 'p';
  // Tout lien vers la messagerie emporte le monde et l'endroit exact d'où l'on vient.
  document.addEventListener('click', function(ev){
    var a = ev.target.closest && ev.target.closest('a[href]'); if (!a) return;
    var u; try { u = new URL(a.getAttribute('href'), location.href); } catch (e) { return; }
    if (u.origin !== location.origin || !/^\/messages(\.html)?$/.test(u.pathname)) return;
    if (!estMessages) {
      var retour = NT_CHEMIN + location.search + location.hash;
      try { sessionStorage.setItem('nt_monde_messages', NT_MONDE); sessionStorage.setItem('nt_retour_messages', retour); } catch (e) {}
      u.searchParams.set('monde', NT_MONDE); u.searchParams.set('retour', retour);
    } else {
      u.searchParams.set('monde', NT_MONDE);
      if (window.NT_RETOUR_MESSAGES) u.searchParams.set('retour', window.NT_RETOUR_MESSAGES);
    }
    a.href = u.pathname + u.search + u.hash;
  }, true);
  var BT = ' <small style="font-size:.72em;font-weight:800;color:#B8892A;letter-spacing:.06em">BIENTÔT</small>';
  var ECURIE = [
    GAZETTE,
    TAGADADA,
    AUDIOPRONO,
    TCHAT_TM,
    CREATEURS,
    ['/ecurie.html', 'Présentation'],
    ['/ecurie.html#metiers', 'Les quatre métiers'],
    ['/ecurie.html#exemple', 'À quoi ressemble une écurie'],
    ['/ecurie.html#regles', 'Comme en vrai : les règles'],
    null,
    ['#h', '<span>Le jeu</span>'],
    ['/mon-ecurie.html#chevaux', 'Mon écurie'],
    ['/palefrenier-manager.html', '🧑‍🌾 Palefrenier'],
    ['/mon-ecurie.html#marche', 'Acheter un cheval ou des parts'],
    ['/montes.html', '🏇 Driver / jockey : montes et forme'],
    ['/eleveur-manager.html', '🐣 Éleveur : mes droits d\'éleveur'],
    ['/entraineur-manager.html', 'Entraîneur'],
    ['/metiers-manager.html', '📜 Permis d\'entraîner et d\'élever'],
    ['/reportage-manager.html', '📸 Écrire un reportage'],
    ['/mon-ecurie.html#annonces', '📢 Les petites annonces'],
    ['/fil-manager.html', '📰 Le fil des écuries'],
    ['/mon-ecurie.html#releve', '🏦 Mon relevé de compte'],
    ['/mon-ecurie.html#concours', '💰 Mon compte concours'],
    ['/mon-ecurie.html#classement', 'Classement des écuries'],
    // 20/12/2026 (Bruno) : un étage « Les concours » sous le jeu (Concours Quinté+, et d'autres à venir)
    null,
    ['#h', '<span>Les concours</span>'],
    ['/concours-manager.html', '🏆 Le Concours Quinté+'],
    ['/cheval-du-jour.html#jour', '⭐ Le cheval du jour'],
    ['/cheval-du-jour.html#course', '🎯 Un cheval par course'],
    ['/mes-commentaires.html', '💬 Mes commentaires'],
    ['/podiums-manager.html', '🏆 Les podiums du mois'],
    ['/podiums-manager.html#or', '🏆 Cravache · Sulky · Étrier d\'or'],
    ['/reglements-manager.html', '📜 Les règlements des concours']
  ];
  var estCrea = /^\/lives(\.html)?$/.test(NT_CHEMIN);
  var tabs = estRacingLifeAutonome ? [['/', 'Racing Life'], null].concat(ECURIE.slice(5), [null, ['https://n-turf.net/', libelleNturf]])
           : estEcurie ? [['/', 'Accueil'], null].concat(ECURIE) : estActeurs ? [['/', 'Accueil'], null].concat(ACTEURS)
           : [['/', 'Accueil']].concat(PRONOS);
  function liens(l){ return l.map(function(t){ return t && t[0] === '#h' ? '<div class="navh">' + t[1] + '</div>' : t && t[0] === '#s' ? '<span style="display:block;padding:7px 14px;opacity:.55;font-size:.95em">' + t[1] + '</span>' : t ? '<a href="'+t[0]+'"'+(t[2] ? ' class="'+t[2]+'"' : '')+'>'+t[1]+'</a>' : '<hr class="navsep">'; }).join(''); }
  function actif(u){
    var n = function(z){ return (z || '/').replace(/\/index(\.html)?$/, '/').replace(/\.html$/, ''); };
    var p = n(NT_CHEMIN), x = u.split('#');
    if (p === '/ticket-du-jour' && /[?&]de=hippodrome/.test(location.search)) p = '/hippodrome'; // ticket d'Hippodrome = sa page
    if (n(x[0]) !== p) return false;
    // Études : deux familles (Quinté+ et course par course) dans la même page
    if (p === '/etudes') { var fam = function(g){ return /^(etquinte|ettickets)?$/.test(g || '') ? 'q' : 'c'; }; return fam(x[1]) === fam(location.hash.slice(1)); }
    if (p === '/ecurie' || p === '/mon-ecurie') return (x[1] || '') === location.hash.slice(1) || (p === '/mon-ecurie' && x[1] === 'chevaux' && !location.hash);
    if (x[1] === 'quinte') return location.hash !== '#cpc' && location.hash !== '#fanny';
    if (x[1] === 'fanny') return location.hash === '#fanny';
    if (x[1] === 'cpc') return location.hash === '#cpc';
    return true;
  }
  // Choix du pays et de la langue (05/12/2026) : bouton à droite de l'en-tête, avec « Choisissez votre pays » écrit dessous
  var TXL = { sv: { t: 'Välj ditt land', p: 'Land', l: 'Språk', DE: 'Tyskland', NL: 'Nederländerna', HK: 'Hongkong', FR: 'Frankrike', BE: 'Belgien', SE: 'Sverige', FI: 'Finland', NO: 'Norge', DK: 'Danmark', IT: 'Italien' },
    fi: { t: 'Valitse maasi', p: 'Maa', l: 'Kieli', DE: 'Saksa', NL: 'Alankomaat', HK: 'Hongkong', FR: 'Ranska', BE: 'Belgia', SE: 'Ruotsi', FI: 'Suomi', NO: 'Norja', DK: 'Tanska', IT: 'Italia' },
    no: { t: 'Velg ditt land', p: 'Land', l: 'Språk', DE: 'Tyskland', NL: 'Nederland', HK: 'Hongkong', FR: 'Frankrike', BE: 'Belgia', SE: 'Sverige', FI: 'Finland', NO: 'Norge', DK: 'Danmark', IT: 'Italia' },
    da: { t: 'Vælg dit land', p: 'Land', l: 'Sprog', DE: 'Tyskland', NL: 'Holland', HK: 'Hongkong', FR: 'Frankrig', BE: 'Belgien', SE: 'Sverige', FI: 'Finland', NO: 'Norge', DK: 'Danmark', IT: 'Italien' } }[NT_LANG]
    || { t: 'Choisissez votre pays', p: 'Pays', l: 'Langue', DE: 'Allemagne', NL: 'Pays-Bas', HK: 'Hong Kong', FR: 'France', BE: 'Belgique', SE: 'Suède', FI: 'Finlande', NO: 'Norvège', DK: 'Danemark', IT: 'Italie' };
  var h = document.createElement('header');
  h.innerHTML =
    '<div class="bar"><button type="button" class="burger" id="burger" aria-label="Menu"><span class="bico">☰</span><span class="blab">Menu</span></button><a class="logo" href="/">' + (estRacingLifeAutonome ? '<span class="ntml"><img src="/icone-racing-life/512.png?v=20270101design3" alt="" class="ntml-img">Racing Life</span>' : '<img class="banniere" src="/banniere.png?v=3" alt="N-TURF – Le collectif des passionnés de courses hippiques">') + '</a><span class="sp"></span>' +
    '<span class="langs" translate="no"><button type="button" class="langB" id="langB" title="' + TXL.t + '">' + NT_DRAP(NT_PAYS) + '<i>▾</i></button><span class="langT">' + TXL.t + '</span><span class="langL" id="langL" hidden>' +
      '<b class="langH">' + TXL.p + '</b>' + ['FR', 'BE', 'DE', 'NL', 'SE', 'FI', 'NO', 'DK', 'HK', 'IT'].map(function(c){ return '<button type="button" data-p="' + c + '"' + (NT_PAYS === c ? ' class="on"' : '') + '>' + NT_DRAP(c) + ' ' + TXL[c] + '</button>'; }).join('') +
      '<b class="langH">' + TXL.l + '</b>' + [['fr', 'FR', 'Français'], ['sv', 'SE', 'Svenska'], ['fi', 'FI', 'Suomi'], ['no', 'NO', 'Norsk'], ['da', 'DK', 'Dansk']].map(function(x){ return '<button type="button" data-l="' + x[0] + '"' + (NT_LANG === x[0] ? ' class="on"' : '') + '>' + NT_DRAP(x[1]) + ' ' + x[2] + '</button>'; }).join('') + '</span></span>' +
    '<span class="compte"><a class="btn" href="' + (estRacingLifeAutonome ? '/#compte' : '/inscription.html#connexion') + '">Se connecter</a> <a class="btn" href="' + (estRacingLifeAutonome ? '/#compte' : '/inscription.html') + '">S\'inscrire</a></span></div>' +
    (estRacingLifeAutonome ? '<a class="devise" href="https://n-turf.net/" style="text-align:right"><b style="font-size:12px">N-TURF, si vous le souhaitez →</b></a>' : '<a class="devise" href="/rejoindre.html"><b>Le collectif des passionnés de courses hippiques de tous horizons</b><span>Réunis par une même passion</span></a>') +
    '<nav class="compart" id="compart">' +
      '<a class="cpb' + (estAccueil ? ' on' : '') + '" href="/">Accueil</a>' +
      '<div class="cpd"><button type="button" class="cpb' + (!estActeurs && !estAccueil && !estCrea && !estEcurie ? ' on' : '') + '" aria-expanded="false">Pronostics ▾</button><div class="cpm">' + liens(PRONOS) + '</div></div>' +
      '<div class="cpd"><button type="button" class="cpb' + (estActeurs ? ' on' : '') + '" aria-expanded="false">Coulisses des Courses ▾</button><div class="cpm">' + liens(ACTEURS) + '</div></div>' +
      '<a class="cpb cpcrea' + (estCrea ? ' on' : '') + '" href="/lives.html">Créateurs de contenu</a>' +
    '</nav>' +
    (estRacingLifeAutonome ? '' : '<div class="ntcr"><a id="cpbCrea" href="/lives.html"' + (estCrea ? ' class="on"' : '') + '>Créateurs de contenu</a></div>') +
    (estAccueil && !estRacingLifeAutonome ? '' : (function(){ var m = estRacingLifeAutonome ? 'e' : NT_MONDE;
      var base = estRacingLifeAutonome ? 'https://n-turf.net' : '';
      return '<nav class="ntm" aria-label="Les trois mondes N-TURF">' +
        '<a href="' + base + '/acteurs.html"' + (m === 'a' ? ' class="on"' : '') + '><img src="/img/accueil-coucher-720.jpg" alt=""><span>Coulisses des Courses</span></a>' +
        '<a href="' + base + '/#pronos"' + (m === 'p' ? ' class="on"' : '') + '><img src="/banniere.png?v=3" alt="" class="lg"><span>Pronostics</span></a>' +
        '<a href="https://racing-life.n-turf.net/mon-ecurie.html?de=nturf#chevaux"' + (m === 'e' ? ' class="on"' : '') + '><img src="/icone-racing-life/512.png?v=20270101design3" alt="" class="lg tm"><span>Racing Life</span></a></nav>' +
        ''; })()) +
    (estRacingLifeAutonome ? '' : '<div class="ntrech" role="search"><input id="ntQ" type="search" placeholder="🔍 Rechercher un cheval, un entraîneur, un driver…" autocomplete="off" aria-label="Rechercher sur le site"><div class="ntrl" id="ntR" hidden></div></div>') +
    '<div class="ticker" id="ticker" hidden><span id="tickerText"></span></div>';
  document.body.insertBefore(h, document.body.firstChild);
  // 26/12/2026 (Bruno) : tout l'en-tête sur un seul socle, logo lisible, hauteur divisée par deux
  (function(){ var bar=h.querySelector('.bar'); ['.ntm','.ntrech','.ticker'].forEach(function(sel){ var el=h.querySelector(sel); if(el) bar.appendChild(el); }); })();
  document.body.classList.add('nt-m-' + NT_MONDE);
  if (estRacingLifeAutonome) document.body.classList.add('nt-racing-autonome');
  // 01/01/2027 (Bruno) : barre du haut Racing Life visible sur toutes les pages du jeu,
  // ordinateur et téléphone, en plus du menu de gauche qui reste la navigation complète.
  if (estEcurie) {
    var qst = document.createElement('style');
    qst.textContent = 'body.nt-racing-autonome header .bar .ntml{display:flex!important;flex-direction:row;align-items:center;color:#1F3A24;text-shadow:none;font-size:20px;white-space:nowrap}body.nt-racing-autonome header .bar .ntml-img{height:38px;width:auto}' +
      '.ntjeu{display:flex;gap:4px;align-items:center;justify-content:center;overflow-x:auto;scrollbar-width:none;padding:5px 6px;background:#fff;border-top:1px solid #DCE8D8}.ntjeu::-webkit-scrollbar{display:none}' +
      '.ntjeu a{flex:0 0 auto;display:flex;align-items:center;justify-content:center;text-align:center;text-decoration:none;background:#fff;border:1px solid #B9CDB4;border-radius:0;padding:5px 9px;color:#1F3A24;font:600 13.5px/1.2 Barlow,Arial,sans-serif;white-space:nowrap}.ntjeu a:hover{border-color:#B8892A}.ntjeu a.on{background:#1F3A24;color:#fff;border-color:#1F3A24}.ntjeu a.ntjeu-nturf{color:#174A8B;border-color:#C3D0E6}' +
      '@media(max-width:899px){.ntjeu{padding:4px;gap:3px;justify-content:flex-start}.ntjeu a{flex:0 0 auto;padding:5px 7px;font-size:13px}}';
    document.head.appendChild(qst);
    var qnav = document.createElement('nav'); qnav.className = 'ntjeu'; qnav.setAttribute('aria-label', 'Racing Life');
    qnav.innerHTML = '<a href="/mon-ecurie.html#chevaux"' + (/^\/mon-ecurie(\.html)?$/.test(NT_CHEMIN) ? ' class="on"' : '') + '>Mon écurie</a>' +
      '<a href="/ecurie.html"' + (/^\/ecurie(\.html)?$/.test(NT_CHEMIN) ? ' class="on"' : '') + '>Présentation</a>' +
      '<a href="/palefrenier-manager.html"' + (/^\/palefrenier-manager(\.html)?$/.test(NT_CHEMIN) ? ' class="on"' : '') + '>Palefrenier</a>' +
      '<a href="/montes.html"' + (/^\/montes(\.html)?$/.test(NT_CHEMIN) ? ' class="on"' : '') + '>Driver / Jockey</a>' +
      '<a href="/entraineur-manager.html"' + (/^\/entraineur-manager(\.html)?$/.test(NT_CHEMIN) ? ' class="on"' : '') + '>Entraîneur</a>' +
      '<a href="/concours-manager.html"' + (/^\/concours-manager(\.html)?$/.test(NT_CHEMIN) ? ' class="on"' : '') + '>Concours</a>' +
      '<a href="/tchat-manager.html"' + (/^\/tchat-manager(\.html)?$/.test(NT_CHEMIN) ? ' class="on"' : '') + '>Tchat</a>' +
      '<a href="/fil-manager.html"' + (/^\/fil-manager(\.html)?$/.test(NT_CHEMIN) ? ' class="on"' : '') + '>Fil des écuries</a>' +
      (estRacingLifeAutonome ? '<a class="ntjeu-nturf" href="https://n-turf.net/">' + libelleNturf + '</a>' : '<a class="ntjeu-nturf" href="/">N-TURF</a>');
    h.appendChild(qnav);
  }
  // 20/12/2026 (Bruno) : le logo Racing Life (vert et or) en bannière du monde Racing Life
  if (NT_MONDE !== 'p' && !estRacingLifeAutonome) { var lg = h.querySelector('.bar .logo'); if (lg) lg.insertAdjacentHTML('beforeend', NT_MONDE === 'e' ? '<span class="ntml"><img src="/icone-racing-life/512.png?v=20270101design3" alt="" class="ntml-img">Racing Life<small>N-TURF</small></span>' : '<span class="ntml">Coulisses des Courses<small>L\'espace des professionnels des courses</small></span>'); }
  // Choix de la langue (drapeaux de l'en-tête)
  var stl = document.createElement('style');
  stl.textContent = '.langs{position:relative;display:inline-flex;flex-direction:column;align-items:center;margin:0 6px}header .bar .langs{grid-column:3;grid-row:1;justify-self:end}.langT{font-size:10.5px;font-weight:700;color:#0D1E3D;margin-top:2px;white-space:nowrap;line-height:1.1;text-align:center}@media (max-width:420px){.langT{font-size:9.5px;white-space:normal;max-width:76px}}.langH{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#6B7A99;padding:6px 8px 2px}.langB{display:inline-flex;align-items:center;gap:3px;background:#fff;border:1px solid #C9960C;border-radius:0;padding:3px 4px;cursor:pointer}.langB i{font-style:normal;font-size:12px;color:#0D1E3D}.langL{position:absolute;right:0;top:100%;z-index:60;background:#fff;border:1px solid #C3D0E6;border-radius:0;box-shadow:0 8px 20px rgba(13,30,61,.2);padding:4px;display:flex;flex-direction:column;min-width:140px}.langL[hidden]{display:none}.langL button{display:flex;align-items:center;gap:8px;background:none;border:0;border-radius:6px;padding:7px 8px;cursor:pointer;font-weight:700;color:#0D1E3D;text-align:left}.langL button.on{background:#EEF3FB}.drap{display:inline-block;width:24px;height:16px;object-fit:cover;border-radius:2px;box-shadow:0 0 0 1px rgba(0,0,0,.18);vertical-align:-2px}.bar img.drap,.langs .drap{width:28px;height:19px;border:0;border-radius:2px}' +
    '@media (max-width:700px){.paysbar{display:grid!important;grid-template-columns:repeat(3,1fr);gap:6px!important}.paysbar>span{grid-column:1/-1;text-align:center}.paysbar a{justify-content:center;padding:4px 2px!important;font-size:12px!important;font-weight:600!important;gap:4px!important;white-space:nowrap;border-radius:10px!important;border-width:1.5px!important;line-height:1.2}.paysbar a img.drap,.paysbar a svg{width:17px!important;height:auto!important}}' + /* téléphone : drapeaux alignés en grille de 3 (06/12/2026) */
    '.paysbar{display:flex;gap:8px;align-items:center;justify-content:center;flex-wrap:wrap;margin:0 0 12px;font-weight:700}.paysbar a{display:inline-flex;gap:6px;align-items:center;padding:6px 12px;border:1px solid #C9960C;border-radius:0;text-decoration:none;color:#0D1E3D;background:#fff}.paysbar a.on{background:#1E5BB5;color:#fff}' +
    'body.pays-se #reels{display:none!important}';
  // Les trois mondes en petit sur chaque page (18/12/2026, Bruno : passer facilement d'un compartiment à l'autre)
  stl.textContent += '.ntq{display:block;margin:0 0 12px;padding:10px 14px;border-radius:12px;background:#FFF3DD;border:1.5px solid #C8942E;color:#3A2615;font:600 14.5px/1.4 Barlow,Arial,sans-serif;text-decoration:none}.ntq b{color:#8A5A2B}';
  stl.textContent += '/* Ambiances par monde */body.nt-m-a{--blue:#8A5A2B;--blue2:#A0692F;--bg:#F6EFE4;--navy:#3A2615;--dark:#5A3A1E;--line:#E2D2B8;--soft:#6B5340;--gold:#C8942E}body.nt-m-e{--blue:#1E4D2E;--blue2:#2F6B45;--bg:#F1F6EA;--navy:#1F3A24;--dark:#2F5233;--line:#CFE0C3;--soft:#4F6B52;--gold:#B8892A}body.nt-m-a header,body.nt-m-e header{border-bottom-color:var(--gold)}body.nt-m-a header .bar,body.nt-m-e header .bar{background-size:cover;background-position:center 45%}body.nt-m-a header .bar{background-image:linear-gradient(90deg,rgba(58,38,21,.25),rgba(58,38,21,.05)),url(/img/accueil-coucher-720.jpg)}body.nt-m-e header .bar{background:radial-gradient(ellipse at center,#2F6B45 0%,#1E4D2E 35%,#1F3A24 100%)}.bar img.tmlogo{display:block;height:42px;width:auto;border:0;border-radius:0;margin:2px 0;filter:drop-shadow(0 3px 6px rgba(0,0,0,.35))}@media(min-width:900px){.bar img.tmlogo{height:46px}}@media(max-width:600px){.bar img.tmlogo{height:34px}}body.nt-m-a .bar img.banniere,body.nt-m-e .bar img.banniere{display:none}.ntml{display:flex;flex-direction:column;align-items:center;font:700 21px/1.05 \'Playfair Display\',Georgia,serif;color:#fff;text-shadow:0 2px 6px rgba(0,0,0,.55);padding:3px 6px;text-align:center}.ntml small{font:800 9px \'Barlow\',Arial,sans-serif;letter-spacing:.1em;color:#FFD979;margin-top:4px;text-transform:uppercase}body.nt-m-e .ntml{color:#fff}@media(max-width:420px){.ntml{font-size:19px;padding:6px 2px}}body.nt-m-a header .burger,body.nt-m-e header .burger{background:rgba(255,255,255,.85);border-radius:10px}body.nt-m-a .devise b,body.nt-m-e .devise b{color:var(--blue)}body.nt-m-a .sidenav,body.nt-m-e .sidenav{background:var(--bg)}body.nt-m-a .ntm a.on{background:#1A2F58;color:#fff}body.nt-m-e .ntm a.on{background:#1E4D2E;color:#fff}body.nt-m-a h1,body.nt-m-a h2{font-family:\'Playfair Display\',Georgia,serif}body.nt-m-a .mainnav a,body.nt-m-e .mainnav a{color:var(--navy)}body.nt-m-a .mainnav a.on,body.nt-m-e .mainnav a.on{color:var(--blue);border-left-color:var(--blue);background:rgba(0,0,0,.05)}body.nt-m-a .sidenav,body.nt-m-e .sidenav{border-right-color:var(--line)}body.nt-m-a .comptitre,body.nt-m-e .comptitre,body.nt-m-a .navh,body.nt-m-e .navh{color:var(--blue)}body.nt-m-a .langT,body.nt-m-e .langT{color:#fff!important;text-shadow:0 1px 3px rgba(0,0,0,.8)}body.nt-m-a .paysbar a{border-color:var(--blue)!important;color:var(--navy)!important}body.nt-m-a .paysbar a.on,body.nt-m-a .paysbar a[aria-current]{background:var(--blue)!important;color:#fff!important}';
  stl.textContent += 'header .compart{display:none!important}.ntcr{text-align:center;margin:0 0 6px}.ntcr a{display:inline-block;font:700 14px Barlow,Arial,sans-serif;color:#174A8B;text-decoration:none;padding:4px 12px;border:1px solid #C3D0E6;border-radius:0;background:#fff}.ntcr a.on,.ntcr a:hover{border-color:#B8892A}.ntcr a.crea-live{background:#e5243b;color:#fff;border-color:#e5243b;animation:crealive 1.4s ease-in-out infinite}.mainnav a.navcrea.crea-live{border-radius:0!important}body[data-page="tagada"]>header .ntcr{display:none!important}.ntm{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;max-width:820px;margin:8px auto 6px;padding:0 8px}.ntm a{display:flex;align-items:center;gap:8px;height:54px;border-radius:0;background:#fff;border:1px solid #C3D0E6;overflow:hidden;text-decoration:none;color:#0e2a5c;font:700 16px/1.1 Barlow,Arial,sans-serif;padding-right:6px}.ntm a img{width:64px;height:100%;object-fit:cover;flex:none}.ntm a img.lg{object-fit:contain;background:#fff;padding:2px}.ntm a img.lg.tm{background:radial-gradient(ellipse at center,#2F6B45,#1F3A24);padding:1px}.ntm a span{overflow:hidden;line-height:1.05}.ntm a.on{border:1px solid #C9960C;font-weight:800;background:#1A2F58;color:#fff}.ntm a:hover{border-color:#B8892A}@media(max-width:420px){.ntm{gap:5px;padding:0 6px}.ntm a{height:50px;font-size:13.5px;gap:4px;padding-right:3px;letter-spacing:-.01em}.ntm a img{width:28px}.ntm a img.lg{width:30px;padding:1px}}';
  stl.textContent += '/* 26/12/2026 (Bruno) : en-tête compact partout, le contenu dès le premier écran */header .bar{padding:2px 12px}header .bar img.banniere{height:36px}header .devise{padding:0 10px 2px}header .devise b{font-size:13px;line-height:1.15}header .devise span{display:none}header .ntm{margin:4px auto 3px;gap:6px}header .ntm a{height:38px;font-size:15px}header .ntm a img{width:46px}header .ntcr{margin:0 0 3px}header .ntcr a{font-size:12.5px;padding:2px 10px}header .ntrech{padding:2px 10px 4px}header .ntrech input{padding:4px 12px;font-size:14px}header .ticker span{padding:3px 0;padding-left:100%;font-size:13.5px}header .enligne{padding:0 10px}header .enligne button{font-size:11.5px;padding:0}@media(max-width:700px){header .bar{padding:2px 8px}header .bar img.banniere{height:30px}header .devise b{font-size:11px}header .ntm{margin:3px auto 2px;padding:0 6px;gap:5px}header .ntm a{height:36px;font-size:13px}header .ntm a img{width:26px}header .ntcr a{font-size:11.5px;padding:1px 9px}header .ntrech{padding:2px 6px 3px}header .ntrech input{padding:4px 11px;font-size:13.5px}header .ticker span{padding:2px 0;padding-left:100%;font-size:12.5px}}';
  document.head.appendChild(stl);
  // Téléphone (06/12/2026, Bruno : « sur tel, quasi 1/3 de la visibilité est prise par N-TURF etc. ») :
  // l'en-tête se range quand on descend dans la page et ne revient que tout en haut de la page.
  (function(){
    var st2 = document.createElement('style');
    st2.textContent = '@media (max-width:700px){body>header{transition:transform .25s ease}body>header.nt-range{transform:translateY(-100%);box-shadow:none}header .bar{grid-template-columns:auto 1fr auto auto!important;padding:3px 8px!important;gap:6px!important}header .bar .burger{grid-column:1!important;padding:0 2px!important}.burger .bico{font-size:22px!important}.burger .blab{font-size:8px!important}header .bar .logo{grid-column:2!important;justify-self:center}.bar img.banniere{height:32px!important}header .bar .langs{grid-column:3!important;grid-row:1!important;margin:0!important}.langT{display:none!important}.langB{padding:1px 3px!important;border-width:1.5px!important}.langB img.drap{width:24px!important;height:auto!important}header .bar .who,header .bar .compte{grid-column:4!important;grid-row:1!important;font-size:10.5px!important;white-space:normal!important;text-align:right;max-width:76px;line-height:1.15}header .bar .compte .btn{padding:4px 8px!important;font-size:12px!important}.devise{padding:0 6px 2px!important}.devise b{font-size:11.5px!important;letter-spacing:.01em!important;color:#A87C06!important}.devise span{display:none!important}.compart{display:grid!important;grid-template-columns:1fr 1fr;padding:0 4px 2px!important;gap:0 4px!important}.compart>*{text-align:center;min-width:0}.compart .cpd{display:block!important}.compart .cpb{display:block!important;width:100%;font-size:15px!important;padding:3px 4px 2px!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.compart .cpd .cpm{left:0!important;transform:none!important}.compart .cpd:nth-child(2) .cpm{left:auto!important;right:0!important}.ticker span{padding:3px 0!important;font-size:13px!important}.enligne{padding:0 8px!important}.enligne button{font-size:11px!important}}';
    document.head.appendChild(st2);
    var soc=document.createElement('style');
    soc.textContent='header{background:#fff!important;border-bottom:3px solid var(--blue);box-shadow:0 2px 10px rgba(13,30,61,.14);overflow:visible}'
    +'header .bar{display:grid!important;box-sizing:border-box;width:100%;max-width:none;margin:0;grid-template-columns:auto minmax(150px,210px) minmax(280px,1fr) auto auto;grid-template-areas:"burger logo rech pays compte" ". . mondes . ." "ticker ticker ticker ticker ticker";align-items:center;gap:5px 14px;padding:6px 16px 0!important;background:#fff!important}'
    +'header .bar>*{min-width:0}header .bar .sp{display:none!important}header .bar .burger{grid-area:burger;justify-self:start}header .bar .logo{grid-area:logo;justify-self:start;display:flex;align-items:center;overflow:visible}'
    +'header .bar img.banniere{display:block!important;height:50px!important;width:auto!important;max-width:200px;object-fit:contain;object-position:left center}header .bar .tmlogo,header .bar .ntml{display:none!important}'
    +'header .devise{display:none!important}'
    +'header .bar .ntm{grid-area:mondes;justify-self:center;width:auto;display:flex;justify-content:center;gap:8px;max-width:100%;margin:0;padding:0}'
    +'header .bar .ntm a{height:44px;width:auto;flex:none;font-size:16.5px;gap:7px;justify-content:center;padding:0 16px 0 6px;border-radius:0}header .bar .ntm a img{width:44px}header .bar .ntm a span{white-space:nowrap}'
    +'header .bar .ntrech{grid-area:rech;justify-self:stretch;width:100%;max-width:560px;margin:0 auto;padding:0!important;position:relative}header .bar .ntrech input{width:100%;box-sizing:border-box;padding:9px 14px!important;font-size:15.5px!important}'
    +'header .bar .langs{grid-area:pays;flex-direction:row!important;align-items:center;gap:6px;margin:0!important;justify-self:end}'
    +'header .bar .langT{display:block!important;font-size:11px;white-space:nowrap;line-height:1.1;text-align:left;color:#0D1E3D!important;text-shadow:none!important}'
    +'header .bar .compte,header .bar .who{grid-area:compte;justify-self:end;white-space:nowrap;font-size:14.5px}'
    +'header .bar .ticker{grid-area:ticker;margin:4px -16px 0;width:calc(100% + 32px)}header .bar .ticker span{padding:4px 0 4px 100%!important;font-size:14.5px!important}'
    +'header .enligne{padding:0 12px}header .enligne button{font-size:11px;padding:1px 0}'
    +'@media(max-width:1100px){header .bar{grid-template-columns:auto minmax(130px,180px) minmax(220px,1fr) auto auto;gap:5px 9px;padding:6px 10px 0!important}header .bar img.banniere{height:44px!important;max-width:170px}header .bar .langT{display:none!important}header .bar .ticker{margin:4px -10px 0;width:calc(100% + 20px)}}'
    +'@media(max-width:700px){header .bar{grid-template-columns:auto minmax(0,1fr) auto auto;grid-template-areas:"burger logo pays compte" "mondes mondes mondes mondes" "rech rech rech rech" "ticker ticker ticker ticker";gap:5px 7px;padding:5px 8px 0!important}'
    +'header .bar .logo{justify-self:center}header .bar img.banniere{height:40px!important;max-width:155px}header .bar .langT{display:none!important}'
    +'header .bar .ntm{width:auto;max-width:100%;gap:5px}header .bar .ntm a{height:40px;font-size:14px;gap:4px;padding:0 9px 0 3px}header .bar .ntm a img{width:24px}'
    +'header .bar .ntrech{max-width:none}header .bar .who,header .bar .compte{font-size:11px!important;max-width:88px;white-space:normal!important;text-align:right;line-height:1.15}'
    +'header .bar .ticker{margin:3px -8px 0;width:calc(100% + 16px)}header .bar .ticker span{font-size:14px!important;padding:3px 0 3px 100%!important}}';
    document.head.appendChild(soc);
    var der = window.pageYOffset || 0, tic = false;
    window.addEventListener('scroll', function(){
      if (tic) return; tic = true;
      requestAnimationFrame(function(){
        tic = false;
        var y = window.pageYOffset || 0;
        // 06/12/2026 (Bruno) : il ne revient qu'une fois remonté tout en haut (sur téléphone, on fait souvent glisser de haut en bas)
        if (window.innerWidth > 700 || y < 140) h.classList.remove('nt-range');
        else if (y > der + 8) { if (!h.querySelector('.langL:not([hidden]), .cpm.open, #enlL:not([hidden])')) h.classList.add('nt-range'); }
        der = y;
      });
    }, { passive: true });
  })();
  h.querySelector('#langB').onclick = function(e){ e.stopPropagation(); var l = h.querySelector('#langL'); l.hidden = !l.hidden; };
  document.addEventListener('click', function(e){ if (!e.target.closest('.langs')) { var l = h.querySelector('#langL'); if (l) l.hidden = true; } });
  h.querySelectorAll('.langL button').forEach(function(b){ b.onclick = function(){
    var l = b.getAttribute('data-l'), c = b.getAttribute('data-p');
    try { if (l) localStorage.setItem('nt_lang', l); if (c) localStorage.setItem('nt_pays', c); } catch (e) {}
    var u = new URL(location.href); u.searchParams.delete('lang'); u.searchParams.delete('pays');
    if (l) { var cible = NT_ADRESSE_LANGUE(l, NT_CHEMIN); if (cible) u.pathname = cible; }
    location.href = u.toString(); }; });
  if (NT_LANG_URL) { NT_RELIER(h); window.addEventListener('load', function(){ NT_RELIER(document); }); }
  // Créateurs de contenu : quand un créateur est en live, le bouton « Créateurs de contenu » passe au rouge et clignote, sur toutes les pages, pour tous
  function majLive(){
    NTC('/api/createurs', 170).then(function(d){
      var n = d ? (d.enLive || 0) : 0;
      document.querySelectorAll('#cpbCrea, .mainnav a.navcrea, #burger').forEach(function(a){ a.classList.toggle('crea-live', n > 0); });
      document.querySelectorAll('#cpbCrea, .mainnav a.navcrea').forEach(function(b){
        b.textContent = n > 0 ? '● En live' : 'Créateurs de contenu';
        b.title = n > 0 ? (n > 1 ? n + ' créateurs en live' : 'Un créateur est en live') : '';
      });
    }).catch(function(){});
  }
  setTimeout(majLive, 800); setInterval(function(){ if (NT_ACTIF()) majLive(); }, 180000);
  // Menu en barre latérale à gauche (toujours visible sur ordinateur, tiroir sur téléphone)
  var side = document.createElement('aside');
  side.className = 'sidenav'; side.id = 'sidenav';
  side.innerHTML = '<button type="button" class="menu-fermer" aria-label="Fermer le menu">×</button><div class="comptitre">' + (estEcurie ? 'Racing Life' : estActeurs ? 'Coulisses des Courses' : 'Pronostics') + '</div><nav class="mainnav">' + liens(tabs) + '</nav>';
  document.body.insertBefore(side, h.nextSibling);
  var voile = document.createElement('div'); voile.className = 'voile'; document.body.appendChild(voile);
  document.body.classList.add('avec-side');
  function fermer(){ document.body.classList.remove('menu-ouvert'); }
  h.querySelector('#burger').onclick = function(){ document.body.classList.toggle('menu-ouvert'); };
  voile.onclick = fermer;
  side.querySelector('.menu-fermer').onclick = fermer;
  side.addEventListener('click', function(e){ if (e.target.tagName === 'A') fermer(); });
  function marquer(){ side.querySelectorAll('.mainnav a').forEach(function(a){ a.classList.toggle('on', actif(a.getAttribute('href'))); }); }
  marquer(); window.addEventListener('hashchange', marquer);
  // Onglet Analyses : caché tant qu'aucune analyse n'est publiée pour aujourd'hui ou demain
  var lienAna = document.querySelectorAll('a[href="/analyses.html"]'); lienAna.forEach(function(a){ a.style.display = 'none'; });
  // Boutons déroulants des deux compartiments
  var cds = h.querySelectorAll('.compart .cpd');
  function fermerCd(sauf){ cds.forEach(function(d){ if (d !== sauf) { d.classList.remove('ouvert'); d.querySelector('button').setAttribute('aria-expanded', 'false'); } }); }
  cds.forEach(function(d){
    var bt = d.querySelector('button');
    bt.onclick = function(e){ e.stopPropagation(); var o = !d.classList.contains('ouvert'); fermerCd(d); d.classList.toggle('ouvert', o); bt.setAttribute('aria-expanded', o ? 'true' : 'false'); };
  });
  document.addEventListener('click', function(e){ if (!e.target.closest('.compart .cpd')) fermerCd(null); });

  // Bandeau défilant, le même sur toutes les pages
  NTC('/api/public', 90).then(function(d){
    // 19/12/2026 (Bruno) : le bandeau défilant des pronostics n'apparaît que dans le monde Pronostics
    if (NT_MONDE !== 'p' || !d.bandeau || !d.bandeau.length) return;
    var e = function(s){ return String(s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
    document.getElementById('tickerText').innerHTML = d.bandeau.map(function(t){ t = String(t); return t.indexOf('!!') === 0 ? '<a href="/concours.html" style="color:#fff;font-weight:800;text-decoration:none">' + e(t.slice(2)) + '</a>' : e(t); }).join(' &nbsp;<b>•</b>&nbsp; ');
    document.getElementById('ticker').hidden = false;
    // vitesse constante, quelle que soit la longueur du texte : environ 55 pixels par seconde
    var sp = document.getElementById('tickerText');
    requestAnimationFrame(function(){ sp.style.animationDuration = Math.max(25, Math.round(sp.scrollWidth / 55)) + 's'; });
  }).catch(function(){});
  // 20/12/2026 (Bruno) : le bandeau défilant de Racing Life, vert, seulement dans le monde Racing Life : les dernières nouvelles
  // du fil des écuries (achats, ventes, courses, récits) et l'écurie en tête. Un appui ouvre le fil complet.
  if (NT_MONDE === 'e') fetch('/api/ecurie?fil=1&n=15', { cache: 'no-store' }).then(function(r){ return r.json(); }).then(function(d){
    var e = function(s){ return String(s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
    var T = ((d && d.fil) || []).map(function(x){ return x.texte; });
    var mil = function(n){ return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
    if (d && d.teteT && d.teteT.nom) T.unshift('💰 En tête de la trésorerie : ' + d.teteT.nom + ' (' + mil(d.teteT.tresor) + ' €)');
    if (d && d.tete && d.tete.nom) T.unshift('🏆 En tête du patrimoine : ' + d.tete.nom + ' (' + mil(d.tete.patrimoine) + ' €)');
    // 28/12/2026 (Bruno) : le gros score du concours Quinté+ en premier dans le bandeau, pour donner envie de jouer
    if (d && d.grosScore && d.grosScore.pseudo) T.unshift('🔥 Gros score au concours Quinté+ ' + d.grosScore.quand + ' : ' + d.grosScore.pseudo + ' a gagné ' + Number(d.grosScore.gains).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' fers ! À vous de jouer pour faire mieux 🏆');
    if (!T.length) T = ['🏇 Racing Life : créez votre écurie, achetez de vrais chevaux et vivez leurs courses en virtuel'];
    var tk = document.getElementById('ticker'), sp = document.getElementById('tickerText');
    if (!tk || !sp) return;
    tk.style.background = '#1F3A24'; tk.style.cursor = 'pointer';
    tk.onclick = function(){ location.href = '/fil-manager.html'; };
    sp.style.color = '#fff';
    sp.innerHTML = T.map(e).join(' &nbsp;<b style="color:#FFD15C">•</b>&nbsp; ');
    tk.hidden = false;
    requestAnimationFrame(function(){ sp.style.animationDuration = Math.max(25, Math.round(sp.scrollWidth / 55)) + 's'; });
  }).catch(function(){});

  // Emplacements réservés aux futures publicités (vides et invisibles pour l'instant)
  var main = document.querySelector('main');
  // Coulisses des Courses : alerte de la dernière séance de qualification (19/12/2026), visible 2 jours
  if (NT_MONDE === 'a' && main && !/^\/qualifications(\.html)?$/.test(NT_CHEMIN)) {
    fetch('/api/qualifications?resume=1', { cache: 'no-store' }).then(function(r){ return r.json(); }).then(function(d){
      var q = d && d.derniere; if (!q || !q.qualifies) return;
      if ((Date.now() - new Date(q.jour + 'T12:00:00').getTime()) > 2.5 * 86400000) return;
      var jr = new Date(q.jour + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
      var a = document.createElement('a'); a.href = '/qualifications.html'; a.className = 'ntq';
      a.innerHTML = '🎓 <b>Qualifications</b> · ' + q.qualifies + ' qualifiés à ' + q.hippo + ' (' + jr + ')' + (q.meilleur ? ' · meilleur temps ' + q.meilleur.nom + ' en ' + q.meilleur.red : '') + ' →';
      main.insertBefore(a, main.firstChild);
    }).catch(function(){});
  }
  // Coulisses des Courses : choix du pays (05/12/2026), chaque pays a son annuaire, jamais mélangé avec la France
  if (estActeurs && main && !/^\/(ma-fiche|fiche-acteur|annonce|deposer-annonce|famille|carnet)(\.html)?$/.test(NT_CHEMIN)) {
    var pb = document.createElement('div'); pb.className = 'paysbar'; pb.setAttribute('translate', 'no');
    var lib = { sv: { t: 'Land:', DE: 'Tyskland', NL: 'Nederländerna', HK: 'Hongkong', FR: 'Frankrike', SE: 'Sverige', FI: 'Finland', NO: 'Norge', DK: 'Danmark', BE: 'Belgien', IT: 'Italien' }, fi: { t: 'Maa:', DE: 'Saksa', NL: 'Alankomaat', HK: 'Hongkong', FR: 'Ranska', SE: 'Ruotsi', FI: 'Suomi', NO: 'Norja', DK: 'Tanska', BE: 'Belgia', IT: 'Italia' },
      no: { t: 'Land:', DE: 'Tyskland', NL: 'Nederland', HK: 'Hongkong', FR: 'Frankrike', SE: 'Sverige', FI: 'Finland', NO: 'Norge', DK: 'Danmark', BE: 'Belgia', IT: 'Italia' }, da: { t: 'Land:', DE: 'Tyskland', NL: 'Holland', HK: 'Hongkong', FR: 'Frankrig', SE: 'Sverige', FI: 'Finland', NO: 'Norge', DK: 'Danmark', BE: 'Belgien', IT: 'Italien' } }[NT_LANG] || { t: 'Pays :', DE: 'Allemagne', NL: 'Pays-Bas', HK: 'Hong Kong', FR: 'France', SE: 'Suède', FI: 'Finlande', NO: 'Norvège', DK: 'Danemark', BE: 'Belgique', IT: 'Italie' };
    pb.innerHTML = '<span>' + lib.t + '</span>' + ['FR', 'BE', 'DE', 'NL', 'SE', 'FI', 'NO', 'DK', 'HK', 'IT'].map(function(c){ return '<a href="?pays=' + c + '" data-p="' + c + '"' + (NT_PAYS === c ? ' class="on"' : '') + '>' + NT_DRAP(c) + ' ' + lib[c] + '</a>'; }).join('');
    var h1 = main.querySelector('h1'); if (h1) h1.insertAdjacentElement('afterend', pb); else main.insertBefore(pb, main.firstChild);
    // Italie (19/12/2026) : ouverte aux pros (pages, métiers, annonces) ; annuaire et fiches des chevaux pas encore
    if (NT_PAYS === 'IT') {
      var itAnn = main.querySelector('#annuaire'), itMsg = 'L\'Italie vient d\'ouvrir dans les Coulisses des Courses : les professionnels italiens peuvent déjà créer leur page. Les fiches des chevaux italiens sont là, l\'annuaire des pros italiens arrive bientôt.';
      if (/^\/(chevaux|cheval)(\.html)?$/.test(NT_CHEMIN)) { var itN = new URLSearchParams(location.search).get('nom'); location.replace((window.NT_LANG_URL ? '/' + NT_LANG_URL : '') + '/cheval-it' + (itN ? '?q=' + encodeURIComponent(itN) : '')); return; }
      var itBloc = function(){ var c = document.createElement('section'); c.className = 'card'; c.innerHTML = '<p style="text-align:center;font-weight:700">' + itMsg + '</p><p style="text-align:center"><a class="btn" href="/espace-pro.html">Créer ma page</a></p>'; return c; };
      if (itAnn) { itAnn.style.display = 'none'; itAnn.insertAdjacentElement('afterend', itBloc()); }
      else if (/^\/(etalons|etalon|croisement|engagements|pro)(\.html)?$/.test(NT_CHEMIN)) {
        Array.prototype.forEach.call(main.children, function(c){ if (c !== pb && c.tagName !== 'H1') c.style.display = 'none'; });
        pb.insertAdjacentElement('afterend', itBloc());
      }
    }
    if (NT_PAYS !== 'FR') {
      document.body.classList.add('pays-se');
      if (false && /^\/(hippodromes|fiche-hippodrome)(\.html)?$/.test(NT_CHEMIN)) {
        Array.prototype.forEach.call(main.children, function(c){ if (c !== pb && c.tagName !== 'H1') c.style.display = 'none'; });
        var sb = document.createElement('section'); sb.className = 'card'; sb.innerHTML = '<p style="text-align:center;font-weight:700">' + ({ FI: 'Les hippodromes de Finlande arrivent bientôt.', NO: 'Les hippodromes de Norvège arrivent bientôt.', DK: 'Les hippodromes du Danemark arrivent bientôt.', BE: 'Les hippodromes de Belgique arrivent bientôt.' }[NT_PAYS] || 'Les hippodromes de Suède arrivent bientôt.') + '</p>';
        pb.insertAdjacentElement('afterend', sb);
      }
    }
  }
  if (main) {
    // 26/12/2026 (Bruno) : l'emplacement partenaire se voit dès le haut de page,
    // sur le côté droit quand l'écran d'ordinateur est assez large, jamais relégué en bas.
    var stPub = document.createElement('style');
    stPub.textContent = '.pub-partenaire{margin:0 0 10px;text-align:center}'
      + '.pub-partenaire a{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;background:linear-gradient(90deg,#0D1E3D,#1E5BB5);border:1.5px solid #F0B429;border-radius:12px;padding:8px 14px;color:#fff;text-decoration:none;box-shadow:0 3px 12px rgba(13,30,61,.16);line-height:1.25}'
      + '.pub-partenaire b{color:#FFD979;font-size:16px;white-space:nowrap}.pub-partenaire span{font-size:14px;font-weight:600}'
      + '.pub-partenaire a:hover{border-color:#FFD979}'
      + '@media(max-width:700px){.pub-partenaire{margin:0 0 8px}.pub-partenaire a{gap:2px 8px;padding:7px 10px;border-radius:10px}.pub-partenaire b{font-size:15px}.pub-partenaire span{font-size:13px}}'
      + '@media(min-width:1750px){.pub-partenaire{position:fixed;right:18px;top:150px;width:184px;margin:0;z-index:20}.pub-partenaire a{flex-direction:column;gap:7px;padding:18px 13px}.pub-partenaire b{font-size:19px;white-space:normal}.pub-partenaire span{font-size:14.5px;line-height:1.35}}';
    document.head.appendChild(stPub);
    var p1 = document.createElement('div'); p1.className = 'pub pub-partenaire'; p1.setAttribute('data-pub', 'haut');
    if (!estRacingLifeAutonome && !/partenariats|admin/.test(NT_CHEMIN)) {
      p1.innerHTML = '<a href="/partenariats.html" aria-label="Devenir partenaire de N-TURF"><b>🤝 Votre bannière ici</b><span>Partenaire des métiers du cheval ? Échange de visibilité pour commencer</span></a>';
    } else { p1.hidden = true; }
    main.insertBefore(p1, main.firstChild);
    var p2 = document.createElement('div'); p2.className = 'pub'; p2.setAttribute('data-pub', 'bas'); p2.hidden = true;
    main.appendChild(p2);
  }
  var f = document.createElement('footer');
  // Retrouvez-nous sur les réseaux (07/12/2026) : ajouter une ligne ici pour un nouveau réseau
  var RESEAUX = [['Facebook', 'https://www.facebook.com/share/1EupX2bB8X/', '#1E5BB5'], ['TikTok', 'https://www.tiktok.com/@zenico2a', '#0D1E3D']];
  f.innerHTML = estRacingLifeAutonome ?
     '<p>Racing Life — la passion du cheval, avant tout.<br><a href="https://n-turf.net/">' + libelleNturf + '</a></p>' :
    '<p class="reseaux"><b>Retrouvez-nous</b>' + RESEAUX.map(function(r){ return '<a href="' + r[1] + '" target="_blank" rel="noopener" style="background:' + r[2] + '">' + r[0] + '</a>'; }).join('') + '</p>' +
    '<p>Jeu responsable · Interdit aux mineurs<br>Joueurs Info Service : 09 74 75 13 13</p>' +
    '<p><a href="/a-propos.html">À propos</a>·<a href="/partenariats.html">Partenariats</a>·<a href="/installer.html">Installer l\'application</a>·<a href="/contact.html">Contactez-nous</a>·<a href="/plan.html">Plan du site</a>·<a href="/mentions-legales.html">Mentions légales</a>·<a href="/confidentialite.html">Confidentialité</a></p>' +
    '<p>© N-TURF</p>';
  var stR = document.createElement('style');
  stR.textContent = 'footer .reseaux{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px}footer .reseaux b{width:100%;text-align:center;font-family:\'Playfair Display\',Georgia,serif;font-size:17px;color:inherit}footer .reseaux a{color:#fff!important;text-decoration:none!important;font-weight:800;border-radius:20px;padding:7px 18px;margin:0!important;border:2px solid #F0B429}';
  document.head.appendChild(stR);
  document.body.appendChild(f);
  // 21/12/2026 (Bruno) : dans Racing Life, chaque nom d'écurie et chaque pseudo prend la couleur de son grade (sans texte)
  if (estEcurie) { var tg = document.createElement('script'); tg.src = '/tm-grades.js?v=20261221a'; document.body.appendChild(tg); }
  // Version suédoise : traduction des textes connus ; le reste reste en français (lang="fr"), le navigateur propose de le traduire
  // 20/12/2026 : Racing Life en anglais pour les visiteurs étrangers (sv/fi/no/da), le reste du site dans leur langue
  var tmEn = NT_LANG !== 'fr' && /^\/((mon-)?ecurie|tchat-manager|concours-manager|fil-manager|cheval-du-jour|montes|palefrenier-manager|metiers-manager|eleveur-manager|reportage-manager|podiums-manager|reglements-manager|mes-commentaires)(\.html)?$/.test(NT_CHEMIN);
  if (tmEn) document.documentElement.lang = 'en';
  if (NT_LANG !== 'fr') { var tsv = document.createElement('script'); tsv.src = '/i18n-' + (tmEn ? 'en' : NT_LANG) + '.js?v=20261227c'; document.body.appendChild(tsv); }

  // Application : enregistrement et bouton « Installer »
  if ('serviceWorker' in navigator && !estRacingLifeAutonome) navigator.serviceWorker.register('/sw.js').catch(function(){});
  window.NTURF_INSTALL = null;
  window.addEventListener('beforeinstallprompt', function(e){
    e.preventDefault(); window.NTURF_INSTALL = e;
    document.querySelectorAll('.btn-install').forEach(function(b){ b.hidden = false; });
  });

  // Membre connecté : afficher son pseudo à la place de « S'inscrire »
  // Un échec ponctuel de /api/moi ne doit ni déconnecter en apparence ni
  // afficher le bandeau rouge : on réessaie deux fois avant de conclure.
  function lireMoi(essai) {
    return fetch('/api/moi', {credentials:'same-origin'})
      .then(function(r){ return r.ok ? r.json() : {connecte:false, horsService: r.status === 404 || r.status >= 500}; })
      .catch(function(){ return {connecte:false, horsService: true}; })
      .then(function(m){
        if (m.horsService && essai < 2) return new Promise(function(res){ setTimeout(function(){ res(lireMoi(essai + 1)); }, 1200); });
        return m;
      });
  }
  window.NTURF_MOI = lireMoi(0)
    .then(function(m){
      // Serveur du site indisponible (ex. plafond gratuit de Cloudflare atteint) : on prévient au lieu d'afficher des pages vides
      if (m.horsService) {
        var hs = document.createElement('div');
        hs.style.cssText = 'background:#b3261e;color:#fff;text-align:center;padding:10px 14px;font-weight:700;font-size:15px;line-height:1.4';
        hs.innerHTML = '⚠️ La partie membres du site est momentanément indisponible (connexion, Tchat, pronostics, jeux). Tout revient vers 1 h du matin, sans aucune perte. Merci de votre patience !';
        h.parentNode.insertBefore(hs, h.nextSibling);
      }
      if (m.analyses || /\/analyses(\.html)?$/.test(location.pathname)) lienAna.forEach(function(a){ a.style.display = ''; });
      if (m.connecte) {
        if (estRacingLifeAutonome) document.querySelectorAll('a').forEach(function(a){ if(a.textContent.trim()==='Ajouter aussi N-TURF') a.textContent='Retour N-TURF'; });
        // 26/12/2026 (Bruno) : forme driver/jockey — encadré en gros à la prochaine visite de chaque
        // joueur, quelle que soit la page, jusqu'au clic « J'ai compris » qui mène à l'entraînement.
        // Bonus +10 % si forme entretenue, malus −10 % si négligée, aucune pénalité avant, 14 jours de grâce.
        if (m.formeAlerte && !NT_POPUP && document.body.getAttribute('data-page') !== 'admin') {
          var fa = document.createElement('div');
          fa.style.cssText = 'background:#fff7e3;border:3px solid #B8892A;border-radius:14px;padding:14px 16px;margin:0 0 14px;color:#1F3A24;font-size:16px;line-height:1.45';
          fa.innerHTML = '<div style="font-size:21px;font-weight:900;margin:0 0 6px">💪 Nouveau : votre forme de driver / jockey compte !</div>' +
            '<p style="margin:0 0 10px">Chaque jour : <b>entraînement physique, diète, repos</b>. Forme entretenue : <b style="color:#1E4D2E">+10 %</b> sur vos gains de monte. Forme négligée : <b style="color:#c62832">−10 %</b>. Aucune pénalité avant cette alerte, puis <b>14 jours de grâce</b> sans malus.</p>' +
            '<button type="button" id="formeAlerteOk" style="border:0;background:#1F3A24;color:#fff;border-radius:12px;padding:13px 20px;font-size:17px;font-weight:800;cursor:pointer;min-height:52px">J\'ai compris → mon entraînement</button>';
          var mnf = document.querySelector('main');
          if (mnf) mnf.insertBefore(fa, mnf.firstChild); else document.body.insertBefore(fa, document.body.firstChild);
          document.getElementById('formeAlerteOk').onclick = function(){
            this.disabled = true;
            fetch('/api/ecurie/montes', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'forme-alerte' }) })
              .then(function(){ location.href = '/montes.html'; })
              .catch(function(){ location.href = '/montes.html'; });
          };
        }
        // 28/12/2026 (Bruno) : rappel quotidien Racing Life — « Avez-vous pensé à nourrir vos
        // chevaux et à entretenir votre forme de jockey ? » Seulement s'il reste quelque chose à
        // faire aujourd'hui (calculé côté serveur dans /api/moi), fermable pour la journée.
        // 30/12/2026 (Bruno) : une seule fois par jour et par joueur — dès que la fenêtre est
        // montrée, on la marque comme vue pour la journée (navigateur et serveur), donc ni les
        // boutons d'action ni « Plus tard » ne la font revenir ensuite, même si tout n'est pas fini.
        if (m.rappelTM && !NT_POPUP && document.body.getAttribute('data-page') !== 'admin') {
          var rt = m.rappelTM;
          var surEcurie = /^\/(mon-ecurie|palefrenier-manager)(\.html)?$/.test(location.pathname);
          var surMontes = /^\/montes(\.html)?$/.test(location.pathname);
          var chevauxRappel = rt.chevaux && !surEcurie;
          var formeRappel = rt.forme && !surMontes;
          var jourRappel = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
          var cleRappel = 'nt_rappel_tm_' + jourRappel + '_' + String(m.pseudo || '').toLowerCase();
          var dejaFerme = false;
          try { dejaFerme = !!localStorage.getItem(cleRappel); } catch (e) {}
          if ((chevauxRappel || formeRappel) && !dejaFerme) {
            var titreRappel = chevauxRappel && formeRappel
              ? 'Avez-vous pensé à nourrir vos chevaux et à entretenir votre forme de jockey ?'
              : chevauxRappel ? 'Avez-vous pensé à nourrir vos chevaux ?'
              : 'Avez-vous pensé à entretenir votre forme de jockey ?';
            var detailRappel = [];
            if (chevauxRappel) detailRappel.push('🐴 <b>' + rt.chevaux + ' cheval' + (rt.chevaux > 1 ? 'aux' : '') + '</b> à nourrir et à soigner aujourd’hui' +
              ' (' + [rt.matin ? 'matin : ' + rt.matin : '', rt.soir ? 'soir : ' + rt.soir : '', rt.carotte ? 'carotte : ' + rt.carotte : '', rt.nettoyage ? 'nettoyage du box : ' + rt.nettoyage : ''].filter(Boolean).join(' · ') + '). Un seul clic fait toute l’écurie.');
            if (formeRappel) detailRappel.push('💪 Votre forme de driver / jockey : <b>' + (rt.formeNb || 0) + ' sur 3</b> fait aujourd’hui (entraînement, diète, repos).');
            var rb = document.createElement('div');
            rb.style.cssText = 'background:#F1F8EC;border:3px solid #1E4D2E;border-radius:14px;padding:14px 16px;margin:0 0 14px;color:#1F3A24;font-size:16px;line-height:1.45';
            rb.innerHTML = '<div style="font-size:21px;font-weight:900;margin:0 0 6px">⏰ ' + titreRappel + '</div>' +
              '<p style="margin:0 0 10px">' + detailRappel.join('<br>') + '</p>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
              (chevauxRappel ? '<a href="/mon-ecurie.html#soins" style="display:inline-block;background:#1F3A24;color:#fff;border-radius:12px;padding:13px 18px;font-size:16px;font-weight:800;text-decoration:none;min-height:52px;box-sizing:border-box">🐴 Nourrir toute mon écurie</a>' : '') +
              (formeRappel ? '<a href="/montes.html" style="display:inline-block;background:#B8892A;color:#fff;border-radius:12px;padding:13px 18px;font-size:16px;font-weight:800;text-decoration:none;min-height:52px;box-sizing:border-box">💪 Entretenir ma forme</a>' : '') +
              '<button type="button" id="rappelTmPlusTard" style="border:2px solid #1F3A24;background:#fff;color:#1F3A24;border-radius:12px;padding:13px 18px;font-size:16px;font-weight:800;cursor:pointer;min-height:52px">Plus tard</button></div>';
            var mnr = document.querySelector('main');
            if (mnr) mnr.insertBefore(rb, mnr.firstChild); else document.body.insertBefore(rb, document.body.firstChild);
            // Montrée une fois aujourd'hui : marquée vue pour la journée, sur cet appareil
            // et côté serveur (autres appareils du même joueur compris).
            try { localStorage.setItem(cleRappel, '1'); } catch (e) {}
            fetch('/api/ecurie/montes', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'rappel-tm-vu' }) }).catch(function(){});
            document.getElementById('rappelTmPlusTard').onclick = function(){
              try { localStorage.setItem(cleRappel, '1'); } catch (e) {}
              rb.remove();
            };
          }
        }
        // Bonus et modification du nouvel an : alerte une seule fois par membre déjà inscrit,
        // seulement à partir du 01/01/2027 à 00 h 01 (Paris), rien avant.
        if (m.cadeauNouvelAn) {
          (function(){
            var cle = 'nt_nouvel_an_2027_' + String(m.pseudo || '').toLowerCase();
            try { if (localStorage.getItem(cle)) return; localStorage.setItem(cle, '1'); } catch (e) { return; }
            var v = document.createElement('div');
            v.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(8,20,45,.62);display:flex;align-items:center;justify-content:center;padding:14px;box-sizing:border-box';
            v.innerHTML = '<div style="background:#fff;color:#14243d;max-width:460px;width:100%;border:3px solid #c9a45c;font-size:16px;line-height:1.45;box-sizing:border-box">' +
              '<div style="background:#1f3a24;color:#fff;font-size:21px;font-weight:800;padding:12px 16px">Bonne année 2027 !</div>' +
              '<div style="padding:14px 16px">' +
              '<p style="margin:0 0 10px">Pour remercier les membres déjà inscrits, <b>500 neurones</b> ont été crédités sur votre compte La Balançoire.</p>' +
              (m.cadeauNouvelAn.turfManager ? '<p style="margin:0 0 10px">Votre écurie Racing Life reçoit aussi une prime de <b>5 000 fers</b> sur sa trésorerie.</p>' : '') +
              '<p style="margin:0 0 10px"><b>Modification Racing Life :</b> les primes d\'éleveur mises de côté sont versées quand la fortune globale atteint <b>150 000 fers</b>. Le permis d\'entraîner et le permis d\'élever démarrent aussi à <b>150 000 fers</b> de fortune globale.</p>' +
              '<p style="margin:0 0 14px">Les droits d\'éleveur restent ouverts à tous, sans plafond de gains pour les acheter, avec des paliers selon la fortune globale : 5 chevaux au départ, 8 à 150 000 fers, 12 à 300 000 fers, 16 à 500 000 fers, 20 à 1 000 000 de fers.</p>' +
              '<p style="margin:0;display:flex;gap:8px;flex-wrap:wrap">' +
              '<a href="/jeu.html" style="display:inline-block;background:#243a56;color:#fff;padding:11px 14px;font-weight:700;text-decoration:none">La Balançoire</a>' +
              '<a href="/metiers-manager.html" style="display:inline-block;background:#1f3a24;color:#fff;padding:11px 14px;font-weight:700;text-decoration:none">Les permis Racing Life</a>' +
              '<button type="button" id="nouvelAnFerme" style="border:2px solid #243a56;background:#fff;color:#243a56;padding:10px 14px;font-size:16px;font-weight:700;cursor:pointer">Fermer</button></p>' +
              '</div></div>';
            document.body.appendChild(v);
            function fermer(){ if (v.parentNode) v.parentNode.removeChild(v); }
            document.getElementById('nouvelAnFerme').onclick = fermer;
            v.addEventListener('click', function(e){ if (e.target === v) fermer(); });
          })();
        }
        // Annonce du 30/11/2026 (fiches des membres + La Balançoire) : une seule fois par membre, 1 minute à l'écran
        (function(){
          var cle = 'nt_annonce_20261130_' + String(m.pseudo || '').toLowerCase();
          try { if (localStorage.getItem(cle)) return; localStorage.setItem(cle, '1'); } catch (e) { return; }
          var v = document.createElement('div');
          v.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(8,20,45,.6);display:flex;align-items:center;justify-content:center;padding:16px';
          v.innerHTML = '<div style="background:#fff;color:#0D1E3D;max-width:420px;width:100%;border-radius:16px;border:3px solid #F0B429;overflow:hidden;font-size:16px;line-height:1.45">' +
            '<div style="background:#0e2a5c;color:#F0B429;font:800 22px \'Barlow Condensed\',Arial,sans-serif;padding:12px 16px">🆕 Nouveau sur N-TURF</div>' +
            '<div style="padding:12px 16px">' +
            '<p style="margin:0 0 10px">À partir d\'aujourd\'hui, chaque jour :</p>' +
            '<p style="margin:0 0 10px">📰 <b>Ta fiche de pronostics, à ton nom</b> : publie tes sélections course par course, avec ton analyse si tu le souhaites. Tous les membres peuvent la consulter, et ton historique est gardé.</p>' +
            '<p style="margin:0 0 12px">🎯 <b>La Balançoire, le nouveau jeu virtuel</b> : choisis tes courses et tes chevaux comme un vrai turfiste, avec 20 neurones par jour (aucun argent réel). Les chevaux joués construisent automatiquement la synthèse des pronos des membres.</p>' +
            '<p style="margin:0;display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="/fiche-pronos.html?p=' + encodeURIComponent(m.pseudo || '') + '#publier">Ma fiche</a><a class="btn" href="/jeu.html">Jouer à La Balançoire</a><button type="button" class="btn ghost" id="annFerme" style="color:#0e2a5c;border-color:#0e2a5c">Fermer <span id="annSec">60</span></button></p>' +
            '</div></div>';
          document.body.appendChild(v);
          var n = 60, t = setInterval(function(){ n--; var s = document.getElementById('annSec'); if (s) s.textContent = n; if (n <= 0) fermer(); }, 1000);
          function fermer(){ clearInterval(t); if (v.parentNode) v.parentNode.removeChild(v); }
          document.getElementById('annFerme').onclick = fermer;
          v.addEventListener('click', function(e){ if (e.target === v) fermer(); });
        })();
        // Statut du jour (04/12/2026) : synthèses collectives ouvertes ou non, et comment les débloquer
        if (m.statut && m.role !== 'admin' && NT_MONDE === 'p') {
          var st = m.statut, bj = st.balancoire || 0, sj = document.createElement('div');
          sj.className = 'statutj ' + (st.ouvert ? 'ok' : 'non');
          sj.innerHTML = st.ouvert
            ? '✅ <b>Tu participes aujourd\'hui</b>' + (st.concours ? ' · concours Quinté+ ✓' : '') + (bj ? ' · La Balançoire : ' + bj + ' course' + (bj > 1 ? 's' : '') : '') + ' — sélections complètes, synthèses, classements et statistiques des membres ouverts.'
            // 15/12/2026 : sans participation, 3 premiers seulement de chaque sélection (comme un visiteur)
            : '🔒 <b>Aujourd\'hui, tu ne vois que les 3 premiers de chaque sélection.</b> Joue ton Quinté+ au concours (30 secondes) ou une course à La Balançoire : sélections complètes, synthèses des membres et classements s\'ouvrent aussitôt.<br><a class="btn" href="/concours.html" style="display:inline-block;margin-top:7px">🏆 Jouer mon Quinté+</a> <a href="/jeu.html" style="font-weight:700;margin-left:6px">🎯 La Balançoire</a>';
          if (!st.ouvert) {
            sj.style.cssText = 'background:#fff3cc;border:2px solid #c98a00;border-radius:10px;padding:10px 12px;margin:0 0 12px;font-size:15px';
            // 15/12/2026 : tant que le membre n'a pas joué, tout ce qui mène au jeu s'allume (menu, cadre, liens des courses)
            sj.className += ' nt-pulse';
            sj.innerHTML = '<b>🔒 Aujourd\'hui, tu ne vois que les 3 premiers de chaque sélection.</b>' +
              '<div style="margin-top:6px">🏆 <b>Concours Quinté+</b> : joue ton Quinté+ (30 secondes) et <b>toutes les sélections du site s\'ouvrent</b> pour la journée.</div>' +
              '<div style="margin-top:4px">🎯 <b>La Balançoire</b> : chaque cheval que tu joues compte dans <b>la synthèse des membres</b>, visible seulement par ceux qui jouent. Une course jouée ouvre aussi tout.</div>' +
              '<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="/concours.html">🏆 Jouer mon Quinté+</a><a class="btn" href="/jeu.html" style="background:#0e2a5c;color:#fff">🎯 La Balançoire</a></div>';
            if (!document.getElementById('ntPulseCss')) { var cssP = document.createElement('style'); cssP.id = 'ntPulseCss';
              cssP.textContent = '@keyframes ntPulse{0%,100%{box-shadow:0 0 0 0 rgba(201,138,0,.65)}50%{box-shadow:0 0 0 8px rgba(201,138,0,0)}}' +
                '.nt-pulse{animation:ntPulse 1.8s ease-in-out infinite}' +
                '.nt-allume{background:#ffe7a3!important;color:#0e2a5c!important;font-weight:800!important;border-radius:8px;animation:ntPulse 1.8s ease-in-out infinite}' +
                '.nt-allume::after{content:"!";display:inline-block;margin-left:6px;background:#c62832;color:#fff;border-radius:50%;width:18px;height:18px;line-height:18px;text-align:center;font-size:12px;font-weight:900;vertical-align:middle}' +
                '.nt-ajouer .pmlien{background:#ffd23f!important;color:#0e2a5c!important;border-color:#c98a00!important;animation:ntPulse 1.8s ease-in-out infinite}';
              document.head.appendChild(cssP); }
            document.body.classList.add('nt-ajouer');
            var bgr = document.getElementById('burger'); if (bgr) bgr.classList.add('nt-pulse'); // téléphone : le menu replié s'allume aussi
            document.querySelectorAll('a[href="/concours.html"], a[href="/jeu.html"]').forEach(function(a){ if (a.closest('.mainnav') || a.closest('nav')) a.classList.add('nt-allume'); });
          }
          var mn = document.querySelector('main'); if (mn) mn.insertBefore(sj, mn.firstChild);
        }
        // Chat flottant sur toutes les pages, sauf la page Chat elle-même
        if (!NT_POPUP && !/\/(chat|tchat-manager)(\.html)?$/.test(location.pathname)) { var cs = document.createElement('script'); cs.src = '/chatflot.js?v=20261231tchats2'; document.body.appendChild(cs); }
        // Banc d'essai (13/12/2026) : visible seulement pour l'administrateur et les membres choisis, sous « Course par course »
        if (m.banc && NT_MONDE === 'p') { var nav3 = side.querySelector('.mainnav'); if (nav3 && !nav3.querySelector('a[href="/banc.html"]')) { var ref = nav3.querySelector('a[href="/jeu.html"]'); var lb = document.createElement('a'); lb.href = '/banc.html'; lb.innerHTML = '🧪 Banc d\'essai'; if (/^\/banc(\.html)?$/.test(location.pathname)) lb.className = 'on'; if (ref && ref.parentNode) ref.parentNode.insertBefore(lb, ref.nextSibling); else nav3.appendChild(lb); } }
        // Hippodrome (Hervé) : bouton spécial, accès direct à son éditeur photos Quinté
        if (m.hippo && NT_MONDE === 'p') { var navH = side.querySelector('.mainnav'); if (navH && !navH.querySelector('a[href="/admin-etudes.html?demain=1"]')) { var lh = document.createElement('a'); lh.href = '/admin-etudes.html?demain=1'; lh.textContent = '📸 Hippodrome · Mes photos Quinté'; if (/^\/admin-etudes(\.html)?$/.test(location.pathname)) lh.className = 'on'; navH.insertBefore(lh, navH.firstChild); } }
        // Administration : lien direct pour ceux qui ont le droit de publier
        if (m.publier && NT_MONDE === 'p') { var nav2 = side.querySelector('.mainnav'); if (nav2 && !nav2.querySelector('a[href="/admin.html"]')) { var la = document.createElement('a'); la.href = '/admin.html'; la.textContent = '⚙ Administration'; if (/^\/admin(\.html)?$/.test(location.pathname)) la.className = 'on'; nav2.insertBefore(la, nav2.firstChild); } }
        // Administrateur : demandes « mot de passe oublié » en attente, bandeau rouge sur toutes les pages
        if (m.demandesMdp && !/admin-membres/.test(location.pathname)) { var mn = document.querySelector('main'); if (mn) { var dm = document.createElement('a'); dm.href = '/admin-membres.html#demandes'; dm.style.cssText = 'display:block;background:#c62832;color:#fff;font-weight:800;padding:10px 14px;border-radius:10px;margin:0 0 12px;text-decoration:none'; dm.textContent = '🔑 ' + m.demandesMdp + ' demande' + (m.demandesMdp > 1 ? 's' : '') + ' de mot de passe oublié — toucher pour répondre'; mn.insertBefore(dm, mn.firstChild); } }
        // Administrateur : Coulisses des Courses, nouvelles demandes de fiche ou fiches mises à jour
        if ((m.acteursDemandes || m.acteursMajs) && !/admin-acteurs/.test(location.pathname)) { var mna = document.querySelector('main'); if (mna) { var da = document.createElement('a'); da.href = '/admin-acteurs.html'; da.style.cssText = 'display:block;background:#1E5BB5;color:#fff;font-weight:800;padding:10px 14px;border-radius:10px;margin:0 0 12px;text-decoration:none';
          var t = []; if (m.acteursDemandes) t.push(m.acteursDemandes + (m.acteursDemandes > 1 ? ' demandes de fiche' : ' demande de fiche')); if (m.acteursMajs) t.push(m.acteursMajs + (m.acteursMajs > 1 ? ' fiches mises à jour' : ' fiche mise à jour'));
          da.textContent = '🐴 Coulisses des Courses : ' + t.join(' · ') + ' → voir'; mna.insertBefore(da, mna.firstChild); } }
        // Administrateur : petites annonces à valider (05/12/2026)
        if (m.annoncesAttente && !/admin-annonces/.test(location.pathname)) { var mnp = document.querySelector('main'); if (mnp) { var dp = document.createElement('a'); dp.href = '/admin-annonces.html'; dp.style.cssText = 'display:block;background:#c98a00;color:#fff;font-weight:800;padding:10px 14px;border-radius:10px;margin:0 0 12px;text-decoration:none'; dp.textContent = '📢 ' + m.annoncesAttente + (m.annoncesAttente > 1 ? ' petites annonces à valider' : ' petite annonce à valider') + ' → voir'; mnp.insertBefore(dp, mnp.firstChild); } }
        // Alertes de départ des courses, sur toutes les pages
        if (!NT_POPUP) { var al = document.createElement('script'); al.src = '/alertes.js?v=20261204a'; document.body.appendChild(al); }
        var b = h.querySelector('.compte');
        var w = document.createElement('span');
        w.className = 'who';
        w.innerHTML = '<a href="/compte.html"><b></b></a> · <a href="#" id="logout">Déconnexion</a>';
        w.querySelector('b').textContent = m.pseudoAffiche || m.pseudo;
        b.replaceWith(w);
        w.querySelector('#logout').onclick = function(e){
          e.preventDefault();
          NTC_VIDER(); fetch('/api/deconnexion',{method:'POST'}).then(function(){ location.href='/'; });
        };
        // Messages privés : enveloppe avec le nombre de messages non lus et de demandes de contact
        var mpl = document.createElement('a'); mpl.href = '/messages.html?monde=' + NT_MONDE + (estMessages ? (window.NT_RETOUR_MESSAGES ? '&retour=' + encodeURIComponent(window.NT_RETOUR_MESSAGES) : '') : '&retour=' + encodeURIComponent(NT_CHEMIN + location.search + location.hash));
        if (/^\/messages(\.html)?$/.test(location.pathname)) { try { Object.keys(localStorage).forEach(function(k){ if (k.indexOf('ntc:/api/social/mp') === 0) localStorage.removeItem(k); }); } catch (x) {} } mpl.className = 'mpbadge'; mpl.title = 'Mes messages'; mpl.textContent = '✉';
        w.insertBefore(mpl, w.firstChild); w.insertBefore(document.createTextNode(' '), mpl.nextSibling);
        var majMp = function(){ NTC('/api/social/mp', 170, {credentials:'same-origin'}, '#' + m.pseudo).then(function(d){
          if (!d) return; var n = (d.nonlus || 0);
          mpl.innerHTML = '✉' + (n ? '<sup>' + n + '</sup>' : '');
          // 20/12/2026 (Bruno) : dire de qui viennent les messages non lus
          var de = (d.conversations || []).filter(function(c){ return c.nonlus && (c.statut === 'accepte' || !c.parMoi); }).map(function(c){ return c.pseudo; });
          mpl.title = de.length ? 'Message' + (n > 1 ? 's' : '') + ' non lu' + (n > 1 ? 's' : '') + ' de : ' + de.join(', ') : 'Mes messages';
        }).catch(function(){}); };
        majMp(); setInterval(function(){ if (NT_ACTIF()) majMp(); }, 180000);
        // Carnets privés des chevaux (19/12/2026) : pastille rouge 🐎 avec le nombre de nouveautés (et l'invitation en attente après connexion)
        try { var inv = localStorage.getItem('nt_carnet_inv'); if (inv && !/\/carnet(\.html)?$/.test(location.pathname)) { location.href = '/carnet.html?inv=' + encodeURIComponent(inv); return; } } catch (x) {}
        var cnl = document.createElement('a'); cnl.href = '/carnet.html'; cnl.className = 'mpbadge'; cnl.title = 'Carnets de mes chevaux'; cnl.hidden = true;
        w.insertBefore(cnl, w.firstChild); w.insertBefore(document.createTextNode(' '), cnl.nextSibling);
        var majCn = function(){ fetch('/api/carnet?mes=1', { cache: 'no-store', credentials: 'same-origin' }).then(function(r){ return r.json(); }).then(function(d){
          if (!d || d.connecte === false) return;
          var n = (d.total || 0) + ((d.demandes && d.demandes.length) || 0);
          cnl.hidden = !((d.carnets && d.carnets.length) || n);
          cnl.innerHTML = '🐎' + (n ? '<sup>' + n + '</sup>' : '');
          NT_BADGE.cn = n; NT_BADGE.maj();
        }).catch(function(){}); };
        majCn(); setInterval(function(){ if (NT_ACTIF()) majCn(); }, 180000);
        // Alertes des joueurs (19/12/2026) : cloche 🔔 avec le nombre d'alertes nouvelles (chevaux, propriétaires, entraîneurs, jockeys suivis qui courent)
        var all = document.createElement('a'); all.href = '/alertes.html'; all.className = 'mpbadge albadge'; all.title = 'Mes alertes'; all.innerHTML = NT_CLOCHE_SVG(0);
        w.insertBefore(all, w.firstChild); w.insertBefore(document.createTextNode(' '), all.nextSibling);
        var majAl = function(){ fetch('/api/alertes?n=1', { cache: 'no-store', credentials: 'same-origin' }).then(function(r){ return r.json(); }).then(function(d){
          if (!d || d.connecte === false) return;
          var n = /\/alertes(\.html)?$/.test(location.pathname) ? 0 : (d.n || 0);
          all.innerHTML = NT_CLOCHE_SVG(n) + (n ? '<sup>' + n + '</sup>' : '');
          NT_BADGE.al = n; NT_BADGE.maj();
        }).catch(function(){}); };
        majAl(); setInterval(function(){ if (NT_ACTIF()) majAl(); }, 180000);
      }
      // Qui est en ligne : voyant vert et nombre ; la liste des pseudos (vers leur fiche) pour les membres
      var enl = document.createElement('div'); enl.className = 'enligne'; enl.hidden = true;
      enl.innerHTML = '<button type="button" id="enlB"><i></i><span></span></button><div id="enlL" hidden></div>';
      h.appendChild(enl);
      // 06/12/2026 (Bruno : « ça fait site totalement vide ») : le compteur « X membres en ligne » n'est plus affiché ;
      // l'appel reste (il signale la présence du membre, utile au Tchat)
      var majEnl = function(){ NTC('/api/social/enligne', 170, {credentials:'same-origin'}, m.connecte ? '#' + m.pseudo : '#v').then(function(d){
        enl.querySelector('span').textContent = d.n + ' membre' + (d.n > 1 ? 's' : '') + ' en ligne';
        var e = function(x){ return String(x).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
        document.getElementById('enlL').innerHTML = m.connecte
          ? (d.pseudos || []).map(function(p){ return '<a href="/fiche.html?p=' + encodeURIComponent(p.pseudo) + '"' + (p.modo ? ' style="color:#d8232f"' : '') + '>' + e(p.pseudo) + '</a>'; }).join('') || '<span>Personne pour l\'instant.</span>'
          : '<span><a href="/inscription.html#connexion">Connecte-toi</a> pour voir qui est en ligne.</span>';
      }).catch(function(){}); };
      document.getElementById('enlB').onclick = function(){ var l = document.getElementById('enlL'); l.hidden = !l.hidden; };
      majEnl(); setInterval(function(){ if (NT_ACTIF()) majEnl(); }, 180000);
      return m;
    });
})();

// Médailles du mois à côté des pseudos : 🥇🥈🥉 concours Quinté+ (bleu) et La Balançoire (vert)
(function(){
  if (document.body.getAttribute('data-page') === 'admin') return;
  var M = null, RANG = ['', '🥇', '🥈', '🥉'], ORD = ['', '1er', '2e', '3e'];
  function cle(p){ return String(p || '').trim().toLowerCase(); }
  function table(o){ var t = {}; Object.keys(o || {}).forEach(function(k){ t[cle(k)] = o[k]; }); return t; }
  function badges(ps){
    var h = '', q = M.q[cle(ps)], p = M.p[cle(ps)];
    if (q) h += '<span class="med q" title="' + ORD[q] + ' du concours Quinté+ ce mois-ci (Globe de Cristal)">' + RANG[q] + '<small>Quinté+</small></span>';
    if (p) h += '<span class="med p" title="' + ORD[p] + ' de La Balançoire ce mois-ci">' + RANG[p] + '<small>Balançoire</small></span>';
    return h;
  }
  function poser(){
    if (!M) return;
    document.querySelectorAll('a[href*="fiche.html?p="]:not([data-med]), .psn:not([data-med])').forEach(function(el){
      el.setAttribute('data-med', '1');
      var ps = el.textContent;
      if (el.tagName === 'A') { try { var v = decodeURIComponent((el.getAttribute('href').split('p=')[1] || '').split('&')[0]); if (cle(v) !== cle(ps)) return; ps = v; } catch (e) { return; } }
      var b = badges(ps); if (b) el.insertAdjacentHTML('afterend', b);
    });
  }
  var attente = false;
  new MutationObserver(function(){ if (attente) return; attente = true; requestAnimationFrame(function(){ attente = false; poser(); }); }).observe(document.body, { childList: true, subtree: true });
  NTC('/api/medailles', 900).then(function(d){ M = { q: table(d.quinte), p: table(d.pronos) }; poser(); }).catch(function(){});
})();

/* Vitrine des pronostiqueurs (14/12/2026) : pastille rouge du nombre de pronostics publiés depuis la dernière visite de la vitrine,
   et point rouge sur le bouton Menu ; la visite de la vitrine remet le compteur à zéro */
(function(){
  if (document.body.getAttribute('data-page') === 'admin') return;
  var CLE = 'nt_vitrine_vu', maintenant = new Date().toISOString().slice(0, 19).replace('T', ' ');
  function lire(){ try { return localStorage.getItem(CLE) || ''; } catch (e) { return ''; } }
  // 20/12/2026 : l'adresse est souvent /fiches-membres sans « .html » (Cloudflare) : la visite n'était pas comptée, le bouton restait rouge
  if (/^\/fiches-membres(\.html)?$/.test(location.pathname)) { try { localStorage.setItem(CLE, maintenant); } catch (e) {} return; }
  var st = document.createElement('style');
  st.textContent = '.vit-n{display:inline-block!important;min-width:22px!important;height:22px!important;padding:0 6px!important;margin:0 0 0 6px!important;border-radius:11px!important;background:#d61f2c!important;color:#fff!important;font:700 13px/22px Arial,sans-serif!important;letter-spacing:0!important;text-transform:none!important;text-align:center;vertical-align:middle;box-sizing:border-box}#burger.vit-new{position:relative}#burger.vit-new::after{content:"";position:absolute;top:2px;right:2px;width:10px;height:10px;border-radius:50%;background:#d61f2c;border:2px solid #fff}';
  document.head.appendChild(st);
  function poser(n){
    document.querySelectorAll('a[href="/fiches-membres.html"]').forEach(function(a){ var s = a.querySelector('.vit-n'); if (!n) { if (s) s.remove(); return; } if (!s) { s = document.createElement('span'); s.className = 'vit-n'; a.appendChild(s); } s.textContent = n > 99 ? '99+' : n; s.title = n + ' nouveau' + (n > 1 ? 'x' : '') + ' pronostic' + (n > 1 ? 's' : ''); });
    var b = document.getElementById('burger'); if (b) b.classList.toggle('vit-new', n > 0);
  }
  fetch('/api/fiches?nouveaux=' + encodeURIComponent(lire()), { credentials: 'same-origin' }).then(function(r){ return r.json(); }).then(function(d){
    var n = (d && d.n) || 0; poser(n);
    if (n) { var att = false; new MutationObserver(function(){ if (att) return; att = true; requestAnimationFrame(function(){ att = false; if (document.querySelector('a[href="/fiches-membres.html"]:not(:has(.vit-n))')) poser(n); }); }).observe(document.body, { childList: true, subtree: true }); }
  }).catch(function(){});
})();

/* Publicités Google AdSense : seulement sur les pages listées dans data/pubs.json (jamais sur l'administration) */
(function(){
  if (NT_POPUP || document.body.getAttribute('data-page') === 'admin' || /admin/.test(location.pathname)) return;
  NTC('/data/pubs.json', 600).then(function(c){
    if (!c || !c.adsense || !c.client) return;
    var p = NT_CHEMIN.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
    var ok = (c.pages || []).some(function(x){ x = String(x); if (x.slice(-1) === '*') return p.indexOf(x.slice(0, -1)) === 0; return x.replace(/\/index\.html$/, '/').replace(/\.html$/, '') === p; });
    if (!ok) return;
    if ((c.pays || []).length && c.pays.indexOf(window.NT_PAYS) < 0) return;
    return (c.membres === false && window.NTURF_MOI ? window.NTURF_MOI : Promise.resolve({})).then(function(m){
    if (m && m.connecte) return;
    if (document.querySelector('script[src*="adsbygoogle"]')) return;
    var s = document.createElement('script'); s.async = true; s.crossOrigin = 'anonymous';
    s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + c.client;
    document.head.appendChild(s);
    });
  }).catch(function(){});
})();

/* Partager une fiche (07/12/2026) : menu de partage du téléphone (WhatsApp, Messenger, SMS…), sinon le lien est copié */
window.NT_PARTAGER = function(url, titre, bouton){
  function fait(txt){ if (!bouton) return; var o = bouton.textContent; bouton.textContent = txt; setTimeout(function(){ bouton.textContent = o; }, 2000); }
  if (navigator.share) { navigator.share({ title: titre, url: url }).catch(function(){}); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(url).then(function(){ fait('Lien copié ✓'); }, function(){ window.prompt('Copiez le lien :', url); }); return; }
  window.prompt('Copiez le lien :', url);
};

/* Fiches des chevaux et des pros (06/12/2026) : un clic ouvre la fiche dans une fenêtre par-dessus la page,
   le joueur ne perd pas ce qu'il était en train de faire. ✕, la touche Échap ou le bouton « retour » du téléphone la ferment. */
(function(){
  var FICHE = /^\/((sv|fi|no|da)\/)?(cheval|pro)(\.html)?(\?|$)/;
  // fiche ouverte en grand : un bouton « Partager » toujours visible, en bas à gauche
  if (!NT_POPUP && /^\/((sv|fi|no|da)\/)?(cheval|pro|famille)(\.html)?$/.test(location.pathname)) {
    var bp = document.createElement('button'); bp.type = 'button'; bp.textContent = 'Partager cette fiche';
    bp.style.cssText = 'position:fixed;left:12px;bottom:14px;z-index:60;background:#F0B429;color:#0D1E3D;border:0;border-radius:22px;padding:10px 16px;font-weight:800;font-size:14px;box-shadow:0 4px 14px rgba(13,30,61,.3);cursor:pointer';
    bp.onclick = function(){ NT_PARTAGER(location.href, document.title, bp); };
    document.body.appendChild(bp);
  }
  if (NT_POPUP) {
    // dans la fenêtre : seulement la fiche, sans en-tête, menu, bandeau ni pied de page
    var st = document.createElement('style');
    st.textContent = 'body>header,body>aside,body>footer,.ticker,.paysbar,.burger,#chatflot,.chatflot{display:none!important}body{padding-top:0!important;padding-left:0!important;margin-left:0!important;background:#fff}main{margin:0 auto!important;padding:10px 12px 30px!important;max-width:none!important}';
    document.head.appendChild(st);
    return;
  }
  var css = document.createElement('style');
  css.textContent = '.ntpop{position:fixed;inset:0;z-index:9999;background:rgba(13,30,61,.55);display:flex;align-items:center;justify-content:center;padding:12px}' +
    '.ntpop .box{position:relative;width:min(780px,100%);height:min(85vh,100%);background:#fff;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.35);overflow:hidden;display:flex;flex-direction:column}' +
    '.ntpop .top{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px 6px 14px;background:#0B3A8C;color:#fff;font-weight:800}' +
    '.ntpop .top a{color:#cfe0ff;font-size:13px;font-weight:700}' +
    '.ntpop .pt{background:#F0B429;color:#0D1E3D;border:0;border-radius:16px;padding:6px 12px;font-weight:800;font-size:13px;cursor:pointer;margin-right:6px}' +
    '.ntpop .x{background:#fff;color:#0B3A8C;border:0;border-radius:50%;width:36px;height:36px;font-size:20px;font-weight:900;cursor:pointer;line-height:36px}' +
    '.ntpop iframe{flex:1;border:0;width:100%}' +
    /* Aperçu des commentaires au survol (28/12/2026, Bruno) : fond bleu pâle
       uniquement sous chaque commentaire, comme sur la fiche du cheval. */
    '.ntapercu{position:fixed;z-index:9998;width:min(540px,94vw);max-height:72vh;overflow:auto;background:#fff;color:#0D1E3D;border:2px solid #A87C06;border-radius:14px;box-shadow:0 14px 42px rgba(13,30,61,.35);padding:14px 16px}' +
    '.ntapercu[hidden]{display:none}' +
    '.ntapercu h3{margin:0;font-size:20px;line-height:1.15;color:#0D1E3D}' +
    '.ntapercu .sous{margin:3px 0 10px;font-size:13px;font-weight:700;color:#5B6B85}' +
    '.ntapercu .course{padding:9px 0;border-top:1px solid #D9DEE8}' +
    '.ntapercu .course b.tete{font-size:14px;color:#0D1E3D}' +
    '.ntapercu .com{margin:6px 0 0;line-height:1.5;color:#1B2F57;background:#EAF2FF;border:1px solid #C9DCF8;border-left:5px solid #7FA8E0;border-radius:8px;padding:9px 11px;font-size:14px}' +
    '.ntapercu .pied{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}' +
    '.ntapercu .pied button{border:0;border-radius:20px;padding:9px 15px;font-weight:800;font-size:14px;cursor:pointer;background:#0D1E3D;color:#fff}' +
    '.ntapercu .pied button.fermer{background:#EEF3FB;color:#0D1E3D;border:1px solid #C3D0E6}' +
    '@media (max-width:700px){.ntapercu{left:10px!important;right:10px;bottom:10px;top:auto!important;width:auto;max-height:74vh}}';
  document.head.appendChild(css);
  var pop = null;
  function fermer(depuisRetour){
    if (!pop) return;
    pop.remove(); pop = null; document.documentElement.style.overflow = '';
    if (!depuisRetour && history.state && history.state.ntpop) history.back();
  }
  function ouvrir(href){
    if (window.NT_CACHER_APERCU) window.NT_CACHER_APERCU();
    fermer(true);
    pop = document.createElement('div'); pop.className = 'ntpop';
    pop.innerHTML = '<div class="box"><div class="top"><span>Fiche</span><span><button type="button" class="pt">Partager</button> <a href="' + href.replace(/"/g, '&quot;') + '" target="_blank" rel="noopener">Ouvrir en grand ↗</a> <button type="button" class="x" aria-label="Fermer">✕</button></span></div><iframe></iframe></div>';
    pop.querySelector('iframe').src = href;
    pop.querySelector('.x').onclick = function(){ fermer(false); };
    pop.querySelector('.pt').onclick = function(){
      var t = ''; try { t = pop.querySelector('iframe').contentDocument.title; } catch (e) {}
      NT_PARTAGER(new URL(href, location.origin).href, t || 'Fiche N-TURF', this);
    };
    pop.onclick = function(e){ if (e.target === pop) fermer(false); };
    document.body.appendChild(pop);
    document.documentElement.style.overflow = 'hidden';
    try { history.pushState({ ntpop: 1 }, ''); } catch (e) {}
  }
  window.NT_OUVRIR_FICHE = ouvrir;
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape') fermer(false); });
  window.addEventListener('popstate', function(){ fermer(true); });

  /* Aperçu des commentaires d'un cheval (28/12/2026, Bruno) : sur ordinateur,
     passer la souris sur le nom d'un cheval montre le commentaire de ses
     5 dernières courses, sans cliquer. Sur téléphone, un premier appui sur
     le nom montre le même aperçu, avec un bouton pour ouvrir la fiche
     complète. Le fond bleu pâle est uniquement sous chaque commentaire. */
  (function(){
    var CHEVAL = /^\/((sv|fi|no|da)\/)?cheval(\.html)?(\?|$)/;
    var tactile = window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches;
    var carte = document.createElement('div');
    carte.className = 'ntapercu'; carte.hidden = true;
    carte.setAttribute('role', 'dialog'); carte.setAttribute('aria-label', 'Commentaire des dernières courses du cheval');
    document.body.appendChild(carte);
    var lienActuel = null, hrefActuel = '', tOuvrir = null, tFermer = null, cache = {};
    function E(x){ return String(x == null ? '' : x).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
    function fr(j){ return j ? String(j).slice(8, 10) + '/' + String(j).slice(5, 7) + '/' + String(j).slice(0, 4) : ''; }
    function lienCheval(e){
      var a = e.target && e.target.closest && e.target.closest('a[href]');
      if (!a || a.target === '_blank') return null;
      if (a.closest('header, aside, footer, .ntrl, .ntpop, .ntapercu, [data-sans-apercu]')) return null;
      return CHEVAL.test(a.getAttribute('href') || '') ? a : null;
    }
    function cacher(){
      clearTimeout(tOuvrir); clearTimeout(tFermer);
      carte.hidden = true; lienActuel = null; hrefActuel = '';
    }
    window.NT_CACHER_APERCU = cacher;
    function fermerPlusTard(){ clearTimeout(tFermer); tFermer = setTimeout(cacher, 320); }
    function positionner(){
      if (!lienActuel || window.innerWidth <= 700) return;
      var r = lienActuel.getBoundingClientRect(), w = Math.min(540, window.innerWidth * 0.94);
      carte.style.width = w + 'px';
      carte.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
      var h = Math.min(carte.scrollHeight, window.innerHeight * 0.72);
      carte.style.top = (r.bottom + 8 + h <= window.innerHeight - 8 ? r.bottom + 8 : Math.max(8, r.top - h - 8)) + 'px';
    }
    function rendre(d, nom){
      var courses = (d && d.courses) || [];
      var h = '<h3>' + E((d && d.nom) || nom) + '</h3>'
        + '<p class="sous">📝 Commentaire de ses 5 dernières courses</p>';
      if (!courses.length) h += '<p class="com">Pas encore de course connue pour ce cheval sur N-TURF.</p>';
      h += courses.map(function(c){
        var res = c.place === 1 ? '1er' : c.place > 1 ? c.place + 'e' : 'non placé';
        var tete = fr(c.jour) + (c.hippo ? ' · ' + E(c.hippo) : '') + (c.prix ? ' — ' + E(c.prix) : '')
          + ' · ' + res + (c.partants && c.place ? ' sur ' + c.partants : '');
        var com = c.note ? E(c.note)
          : 'Il termine ' + res + (c.partants ? ' sur ' + c.partants + ' partants' : '')
            + '. Le compte rendu de son parcours n\'est pas encore publié pour cette sortie.';
        return '<div class="course"><b class="tete">' + tete + '</b><p class="com">' + com + '</p></div>';
      }).join('');
      h += '<div class="pied"><button type="button" class="fiche">Voir sa fiche complète</button>'
        + '<button type="button" class="fermer">Fermer</button></div>';
      carte.innerHTML = h;
      carte.querySelector('.fermer').onclick = cacher;
      carte.querySelector('.fiche').onclick = function(){
        var href = hrefActuel; cacher();
        if (FICHE.test(location.pathname)) location.href = href; else ouvrir(href);
      };
      positionner();
    }
    function montrer(a){
      clearTimeout(tOuvrir); clearTimeout(tFermer);
      lienActuel = a; hrefActuel = a.getAttribute('href');
      var nom = (a.textContent || '').replace(/\s+/g, ' ').trim();
      carte.hidden = false;
      if (cache[hrefActuel]) { rendre(cache[hrefActuel], nom); return; }
      carte.innerHTML = '<h3>' + E(nom) + '</h3><p class="sous">📝 Commentaire de ses 5 dernières courses</p>'
        + '<p class="com">Je lis ses derniers commentaires…</p>';
      positionner();
      var href = hrefActuel, u;
      try { u = new URL(href, location.origin); } catch (e) { return; }
      var api = '/api/cheval?apercu=1&nom=' + encodeURIComponent(u.searchParams.get('nom') || nom)
        + '&d=' + encodeURIComponent(u.searchParams.get('d') || '');
      fetch(api, { cache: 'no-store' }).then(function(r){ return r.json(); }).then(function(d){
        cache[href] = d || { nom: nom, courses: [] };
        if (hrefActuel === href && !carte.hidden) rendre(cache[href], nom);
      }).catch(function(){
        if (hrefActuel === href && !carte.hidden) rendre({ nom: nom, courses: [] }, nom);
      });
    }
    carte.addEventListener('mouseenter', function(){ clearTimeout(tFermer); });
    carte.addEventListener('mouseleave', function(){ if (!tactile) fermerPlusTard(); });
    if (!tactile) {
      document.addEventListener('mouseover', function(e){
        var a = lienCheval(e); if (!a) return;
        if (a === lienActuel && !carte.hidden) { clearTimeout(tFermer); return; }
        clearTimeout(tOuvrir);
        tOuvrir = setTimeout(function(){ montrer(a); }, 300);
      });
      document.addEventListener('mouseout', function(e){
        var a = lienCheval(e); if (!a) return;
        if (e.relatedTarget && a.contains(e.relatedTarget)) return;
        clearTimeout(tOuvrir);
        if (a === lienActuel && !(e.relatedTarget && carte.contains(e.relatedTarget))) fermerPlusTard();
      });
      document.addEventListener('focusin', function(e){
        var a = lienCheval(e); if (a) montrer(a);
      });
      document.addEventListener('focusout', function(e){
        var a = lienCheval(e);
        if (a && a === lienActuel && !(e.relatedTarget && carte.contains(e.relatedTarget))) fermerPlusTard();
      });
      window.addEventListener('scroll', function(e){
        if (!carte.hidden && e.target === document) cacher();
      }, true);
    } else {
      // Téléphone : premier appui sur le nom = aperçu ; la fiche complète
      // s'ouvre avec le bouton de l'aperçu, ou par un second appui sur le nom.
      document.addEventListener('click', function(e){
        var a = lienCheval(e); if (!a) return;
        if (FICHE.test(location.pathname)) return;
        if (a === lienActuel && !carte.hidden) { cacher(); return; }
        e.preventDefault(); e.stopPropagation();
        montrer(a);
      }, true);
      document.addEventListener('click', function(e){
        if (!carte.hidden && !carte.contains(e.target) && !lienCheval(e)) cacher();
      });
    }
    document.addEventListener('keydown', function(e){ if (e.key === 'Escape') cacher(); });
    window.addEventListener('resize', function(){ if (!carte.hidden) positionner(); });
  })();
  document.addEventListener('click', function(e){
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.target === '_blank') return;
    var h = a.getAttribute('href');
    if (!FICHE.test(h)) return;
    // on est déjà sur une fiche (page ouverte en grand) : navigation normale
    if (FICHE.test(location.pathname)) return;
    e.preventDefault();
    ouvrir(h);
  });
})();


/* Moteur de recherche (07/12/2026) : une case sous le menu, sur toutes les pages.
   La liste des noms (chevaux et pros) est chargée une seule fois, au premier clic dans la case ; la recherche se fait ensuite
   dans la page, sur n'importe quelle partie du nom (« JALMA » trouve OHLALA JALMA). Un clic ouvre la fiche. */
(function(){
  var q = document.getElementById('ntQ'), R = document.getElementById('ntR');
  if (!q || !R) return;
  var st = document.createElement('style');
  st.textContent = '.ntrech{position:relative;max-width:760px;margin:0 auto;padding:4px 10px 6px}' +
    '.ntrech input{width:100%;border:1.5px solid #C3D0E6;border-radius:20px;padding:7px 14px;font-size:15px;background:#fff;color:#0D1E3D}' +
    '.ntrl{position:absolute;left:10px;right:10px;top:100%;z-index:70;background:#fff;border:1px solid #C3D0E6;border-radius:12px;box-shadow:0 10px 24px rgba(13,30,61,.25);max-height:70vh;overflow:auto;padding:4px 0}' +
    '.ntrl[hidden]{display:none}.ntrl b.h{display:block;padding:8px 14px 2px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#1E5BB5}' +
    '.ntrl a{display:flex;justify-content:space-between;gap:8px;padding:9px 14px;color:#0D1E3D;text-decoration:none;font-weight:700;font-size:15px}.ntrl a:hover,.ntrl a.on{background:#EEF3FB}' +
    '.ntrl a small{color:#5b6b85;font-weight:600;font-size:12px;white-space:nowrap}.ntrl p{margin:0;padding:10px 14px;color:#5b6b85;font-size:14px}' +
    '@media (max-width:700px){.ntrech{padding:2px 6px 4px}.ntrech input{padding:5px 12px;font-size:14px}}';
  document.head.appendChild(st);
  var D = null, enCours = null;
  function sans(x){ return String(x || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function E(x){ return String(x == null ? '' : x).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function charger(){
    if (D || enCours) return enCours;
    enCours = fetch('/api/recherche').then(function(r){ return r.json(); }).then(function(d){
      D = { c: (d.c || []).map(function(x){ return [x[0], x[1], sans(x[0])]; }), p: (d.p || []).map(function(x){ return [x[0], x[1], x[2], sans(x[1])]; }) };
      return D;
    }).catch(function(){ enCours = null; });
    return enCours;
  }
  var TYPE = { e: 'Entraîneur', j: 'Jockey · driver', l: 'Éleveur', c: 'Écurie · propriétaire' };
  // classement : le nom qui commence par le texte, puis un mot qui commence par le texte, puis le texte n'importe où
  function rang(n, t){ return n.indexOf(t) === 0 ? 0 : (' ' + n).indexOf(' ' + t) >= 0 ? 1 : 2; }
  function chercher(){
    var t = sans(q.value);
    if (t.length < 2) { R.hidden = true; R.innerHTML = ''; return; }
    if (!D) { R.hidden = false; R.innerHTML = '<p>Recherche…</p>'; var p = charger(); if (p) p.then(chercher); return; }
    var C = [], P = [];
    for (var i = 0; i < D.c.length && C.length < 400; i++) if (D.c[i][2].indexOf(t) >= 0) C.push(D.c[i]);
    for (var k = 0; k < D.p.length && P.length < 400; k++) if (D.p[k][3].indexOf(t) >= 0) P.push(D.p[k]);
    C.sort(function(a, b){ return rang(a[2], t) - rang(b[2], t) || a[2].length - b[2].length; });
    P.sort(function(a, b){ return rang(a[3], t) - rang(b[3], t); });
    var h = '';
    if (C.length) h += '<b class="h">Chevaux</b>' + C.slice(0, 8).map(function(x){
      return '<a href="/cheval.html?nom=' + encodeURIComponent(x[0]) + '&pays=FR&d=' + (x[1] === 'T' ? 'Trot' : 'Galop') + '">' + E(x[0]) + '<small>' + (x[1] === 'T' ? 'Trot' : 'Galop') + '</small></a>'; }).join('');
    if (P.length) h += '<b class="h">Les acteurs des courses</b>' + P.slice(0, 6).map(function(x){
      return '<a href="/pro.html?id=' + encodeURIComponent(x[0]) + '">' + E(x[1]) + '<small>' + TYPE[x[2]] + '</small></a>'; }).join('');
    R.innerHTML = h || '<p>Aucun cheval ni acteur des courses trouvé. Les chevaux connus sont ceux qui ont couru en France depuis que N-TURF enregistre les courses.</p>';
    R.hidden = false;
  }
  var tm;
  q.addEventListener('focus', function(){ charger(); if (q.value) chercher(); });
  q.addEventListener('input', function(){ clearTimeout(tm); tm = setTimeout(chercher, 150); });
  q.addEventListener('keydown', function(e){
    if (e.key === 'Escape') { R.hidden = true; q.blur(); }
    if (e.key === 'Enter') { var a = R.querySelector('a'); if (a) { e.preventDefault(); a.click(); } }
  });
  R.addEventListener('click', function(e){
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    e.preventDefault(); R.hidden = true;
    if (window.NT_OUVRIR_FICHE && !/^\/((sv|fi|no|da)\/)?(cheval|pro)(\.html)?$/.test(location.pathname)) window.NT_OUVRIR_FICHE(a.getAttribute('href'));
    else location.href = a.getAttribute('href');
  });
  document.addEventListener('click', function(e){ if (!e.target.closest || !e.target.closest('.ntrech')) R.hidden = true; });
})();

/* Liens « en direct » (Equidia, ATG, Veikkaus, Rikstoto) — 11/12/2026 : sur ordinateur, ils s'ouvrent dans une fenêtre
   à part, en haut à droite, pour garder N-TURF ouvert à côté. Trois tailles au choix (Petite / Moyenne / Grande),
   posées à côté du lien et retenues pour la fois suivante ; changer de taille rouvre la fenêtre à la nouvelle taille.
   Sur téléphone, rien ne change. */
(function(){
  var DIRECTS = /(^|\.)(equidia\.fr|atg\.se|veikkaus\.fi|rikstoto\.no)$/i;
  var TAILLES = { P: [480, 320], M: [720, 470], G: [1000, 650] };
  var fen = null, derniere = null;
  function surOrdi(){ try { return window.matchMedia('(pointer: fine) and (min-width: 900px)').matches; } catch (e) { return false; } }
  function taille(){ var t = 'M'; try { t = localStorage.getItem('nt_direct_taille') || 'M'; } catch (e) {} return TAILLES[t] ? t : 'M'; }
  function hote(a){ try { return new URL(a.href, location.href).hostname; } catch (x) { return ''; } }
  function ouvrir(url){
    var d = TAILLES[taille()], L = Math.min(d[0], (screen.availWidth || 1280) - 40), H = Math.min(d[1], (screen.availHeight || 800) - 100);
    var sw = (screen.availWidth || 1280), sl = (screen.availLeft || 0), st = (screen.availTop || 0);
    try { if (fen && !fen.closed) fen.close(); } catch (x) {}
    fen = window.open(url, 'nturf_direct', 'popup=yes,resizable=yes,width=' + L + ',height=' + H + ',left=' + Math.max(sl, sl + sw - L - 20) + ',top=' + (st + 60));
    if (fen) { derniere = url; try { fen.focus(); } catch (x) {} }
    return !!fen;
  }
  function marquer(){
    document.querySelectorAll('.nt-tailles').forEach(function(z){
      z.querySelectorAll('button').forEach(function(b){ var on = b.getAttribute('data-t') === taille(); b.style.background = on ? '#1f5fbf' : '#dbe6f7'; b.style.color = on ? '#fff' : '#0e2a5c'; });
    });
  }
  function poser(){
    if (!surOrdi()) return;
    document.querySelectorAll('a[href]').forEach(function(a){
      if (a.getAttribute('data-nt-direct') || !DIRECTS.test(hote(a))) return;
      a.setAttribute('data-nt-direct', '1');
      var z = document.createElement('span'); z.className = 'nt-tailles';
      z.style.cssText = 'display:inline-flex;gap:4px;align-items:center;margin-left:8px;font-size:12px;color:#4a6290;vertical-align:middle';
      z.innerHTML = 'Fenêtre :' + ['P', 'M', 'G'].map(function(t){ return '<button type="button" data-t="' + t + '" title="' + ({P:'Petite',M:'Moyenne',G:'Grande'})[t] + ' fenêtre" style="border:0;border-radius:6px;padding:2px 8px;font:inherit;font-weight:700;cursor:pointer">' + ({P:'Petite',M:'Moyenne',G:'Grande'})[t] + '</button>'; }).join('');
      z.addEventListener('click', function(e){
        var b = e.target.closest('button[data-t]'); if (!b) return;
        e.preventDefault(); e.stopPropagation();
        try { localStorage.setItem('nt_direct_taille', b.getAttribute('data-t')); } catch (x) {}
        marquer();
        if (fen && !fen.closed) ouvrir(derniere || a.href);
      });
      a.insertAdjacentElement('afterend', z);
    });
    marquer();
  }
  var attente = false;
  new MutationObserver(function(){ if (attente) return; attente = true; requestAnimationFrame(function(){ attente = false; poser(); }); }).observe(document.body, { childList: true, subtree: true });
  poser();

  /* Aperçu des commentaires d'un cheval (28/12/2026, Bruno) : sur ordinateur,
     passer la souris sur le nom d'un cheval montre le commentaire de ses
     5 dernières courses, sans cliquer. Sur téléphone, un premier appui sur
     le nom montre le même aperçu, avec un bouton pour ouvrir la fiche
     complète. Le fond bleu pâle est uniquement sous chaque commentaire. */
  (function(){
    var CHEVAL = /^\/((sv|fi|no|da)\/)?cheval(\.html)?(\?|$)/;
    var tactile = window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches;
    var carte = document.createElement('div');
    carte.className = 'ntapercu'; carte.hidden = true;
    carte.setAttribute('role', 'dialog'); carte.setAttribute('aria-label', 'Commentaire des dernières courses du cheval');
    document.body.appendChild(carte);
    var lienActuel = null, hrefActuel = '', tOuvrir = null, tFermer = null, cache = {};
    function E(x){ return String(x == null ? '' : x).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
    function fr(j){ return j ? String(j).slice(8, 10) + '/' + String(j).slice(5, 7) + '/' + String(j).slice(0, 4) : ''; }
    function lienCheval(e){
      var a = e.target && e.target.closest && e.target.closest('a[href]');
      if (!a || a.target === '_blank') return null;
      if (a.closest('header, aside, footer, .ntrl, .ntpop, .ntapercu, [data-sans-apercu]')) return null;
      return CHEVAL.test(a.getAttribute('href') || '') ? a : null;
    }
    function cacher(){
      clearTimeout(tOuvrir); clearTimeout(tFermer);
      carte.hidden = true; lienActuel = null; hrefActuel = '';
    }
    window.NT_CACHER_APERCU = cacher;
    function fermerPlusTard(){ clearTimeout(tFermer); tFermer = setTimeout(cacher, 320); }
    function positionner(){
      if (!lienActuel || window.innerWidth <= 700) return;
      var r = lienActuel.getBoundingClientRect(), w = Math.min(540, window.innerWidth * 0.94);
      carte.style.width = w + 'px';
      carte.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
      var h = Math.min(carte.scrollHeight, window.innerHeight * 0.72);
      carte.style.top = (r.bottom + 8 + h <= window.innerHeight - 8 ? r.bottom + 8 : Math.max(8, r.top - h - 8)) + 'px';
    }
    function rendre(d, nom){
      var courses = (d && d.courses) || [];
      var h = '<h3>' + E((d && d.nom) || nom) + '</h3>'
        + '<p class="sous">📝 Commentaire de ses 5 dernières courses</p>';
      if (!courses.length) h += '<p class="com">Pas encore de course connue pour ce cheval sur N-TURF.</p>';
      h += courses.map(function(c){
        var res = c.place === 1 ? '1er' : c.place > 1 ? c.place + 'e' : 'non placé';
        var tete = fr(c.jour) + (c.hippo ? ' · ' + E(c.hippo) : '') + (c.prix ? ' — ' + E(c.prix) : '')
          + ' · ' + res + (c.partants && c.place ? ' sur ' + c.partants : '');
        var com = c.note ? E(c.note)
          : 'Il termine ' + res + (c.partants ? ' sur ' + c.partants + ' partants' : '')
            + '. Le compte rendu de son parcours n\'est pas encore publié pour cette sortie.';
        return '<div class="course"><b class="tete">' + tete + '</b><p class="com">' + com + '</p></div>';
      }).join('');
      h += '<div class="pied"><button type="button" class="fiche">Voir sa fiche complète</button>'
        + '<button type="button" class="fermer">Fermer</button></div>';
      carte.innerHTML = h;
      carte.querySelector('.fermer').onclick = cacher;
      carte.querySelector('.fiche').onclick = function(){
        var href = hrefActuel; cacher();
        if (FICHE.test(location.pathname)) location.href = href; else ouvrir(href);
      };
      positionner();
    }
    function montrer(a){
      clearTimeout(tOuvrir); clearTimeout(tFermer);
      lienActuel = a; hrefActuel = a.getAttribute('href');
      var nom = (a.textContent || '').replace(/\s+/g, ' ').trim();
      carte.hidden = false;
      if (cache[hrefActuel]) { rendre(cache[hrefActuel], nom); return; }
      carte.innerHTML = '<h3>' + E(nom) + '</h3><p class="sous">📝 Commentaire de ses 5 dernières courses</p>'
        + '<p class="com">Je lis ses derniers commentaires…</p>';
      positionner();
      var href = hrefActuel, u;
      try { u = new URL(href, location.origin); } catch (e) { return; }
      var api = '/api/cheval?apercu=1&nom=' + encodeURIComponent(u.searchParams.get('nom') || nom)
        + '&d=' + encodeURIComponent(u.searchParams.get('d') || '');
      fetch(api, { cache: 'no-store' }).then(function(r){ return r.json(); }).then(function(d){
        cache[href] = d || { nom: nom, courses: [] };
        if (hrefActuel === href && !carte.hidden) rendre(cache[href], nom);
      }).catch(function(){
        if (hrefActuel === href && !carte.hidden) rendre({ nom: nom, courses: [] }, nom);
      });
    }
    carte.addEventListener('mouseenter', function(){ clearTimeout(tFermer); });
    carte.addEventListener('mouseleave', function(){ if (!tactile) fermerPlusTard(); });
    if (!tactile) {
      document.addEventListener('mouseover', function(e){
        var a = lienCheval(e); if (!a) return;
        if (a === lienActuel && !carte.hidden) { clearTimeout(tFermer); return; }
        clearTimeout(tOuvrir);
        tOuvrir = setTimeout(function(){ montrer(a); }, 300);
      });
      document.addEventListener('mouseout', function(e){
        var a = lienCheval(e); if (!a) return;
        if (e.relatedTarget && a.contains(e.relatedTarget)) return;
        clearTimeout(tOuvrir);
        if (a === lienActuel && !(e.relatedTarget && carte.contains(e.relatedTarget))) fermerPlusTard();
      });
      document.addEventListener('focusin', function(e){
        var a = lienCheval(e); if (a) montrer(a);
      });
      document.addEventListener('focusout', function(e){
        var a = lienCheval(e);
        if (a && a === lienActuel && !(e.relatedTarget && carte.contains(e.relatedTarget))) fermerPlusTard();
      });
      window.addEventListener('scroll', function(e){
        if (!carte.hidden && e.target === document) cacher();
      }, true);
    } else {
      // Téléphone : premier appui sur le nom = aperçu ; la fiche complète
      // s'ouvre avec le bouton de l'aperçu, ou par un second appui sur le nom.
      document.addEventListener('click', function(e){
        var a = lienCheval(e); if (!a) return;
        if (FICHE.test(location.pathname)) return;
        if (a === lienActuel && !carte.hidden) { cacher(); return; }
        e.preventDefault(); e.stopPropagation();
        montrer(a);
      }, true);
      document.addEventListener('click', function(e){
        if (!carte.hidden && !carte.contains(e.target) && !lienCheval(e)) cacher();
      });
    }
    document.addEventListener('keydown', function(e){ if (e.key === 'Escape') cacher(); });
    window.addEventListener('resize', function(){ if (!carte.hidden) positionner(); });
  })();
  document.addEventListener('click', function(e){
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || !surOrdi() || !DIRECTS.test(hote(a))) return;
    if (ouvrir(new URL(a.href, location.href).href)) e.preventDefault();
  }, true);
})();

/* La Gazette de N-TURF (27/12/2026, Bruno) : à l'arrivée du membre connecté,
   les trois journaux du jour, il lit ou il ferme, une seule fois par jour. */
(function(){
  if (window.NT_POPUP || /admin|\/(journal|gazette)(\/|$)/.test(location.pathname)) return;
  var jour = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  function afficher(m){
    if (!m || !m.connecte) return;
    var cle = 'nt_gazette_' + jour + '_' + String(m.pseudo || '').toLowerCase();
    try { if (localStorage.getItem(cle)) return; } catch (e) { return; }
    var v = document.createElement('div');
    v.setAttribute('role','dialog'); v.setAttribute('aria-label','La Gazette de N-TURF');
    v.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(8,20,45,.62);display:flex;align-items:center;justify-content:center;padding:16px';
    var dateJour = new Date().toLocaleDateString('fr-FR', { weekday:'long', day:'numeric', month:'long', year:'numeric', timeZone:'Europe/Paris' });
    v.innerHTML = '<div style="background:#fffdf6;color:#0D1E3D;max-width:980px;width:100%;max-height:92vh;overflow:auto;border:3px solid #0D1E3D;padding:18px 20px 20px;font-size:16px;line-height:1.45;box-shadow:0 18px 50px rgba(0,0,0,.35)">' +
      '<div class="gazette-mast" style="margin-top:0"><div class="gm-date"><span>N-TURF</span><span>' + dateJour + '</span><span>Gratuit</span></div><h1>📰 La Gazette de N-TURF</h1><div class="gm-devise">Un seul journal, trois visions : la passion du cheval, avant tout.</div></div>' +
      '<div class="gazette-front" style="margin:0 0 14px">' +
      '<a class="gazette-card" href="/gazette#p2" data-gazette><small>🏇 Journal des Courses</small><h2>Qui tiendra son rang aujourd’hui ?</h2><p>Favoris du matin réunion par réunion, Quinté+, ticket et cheval du jour. Hier, l’arrivée a parlé.</p><strong>Lire le journal →</strong></a>' +
      '<a class="gazette-card pro" href="/gazette#p3" data-gazette><small>🐴 Journal des Pros</small><h2>Les professionnels en pleine lumière</h2><p>Entraîneurs, drivers, jockeys, éleveurs et chevaux en vue, hier et aujourd’hui.</p><strong>Lire le journal →</strong></a>' +
      '<a class="gazette-card manager" href="/gazette#p4" data-gazette><small>🐎 Journal des Écuries</small><h2>Qui prendra la tête des écuries ?</h2><p>Montes des joueurs, cœurs des joueurs, trésoreries et vie de Racing Life.</p><strong>Lire le journal →</strong></a>' +
      '</div>' +
      '<a href="/gazette" data-gazette style="display:block;margin:0 auto 10px;max-width:420px;text-align:center;border:2px solid #A87C06;background:#A87C06;color:#fff;padding:13px 22px;font-size:17px;font-weight:900;text-decoration:none;min-height:52px">📰 Feuilleter la Gazette</a>' +
      '<button type="button" id="gazetteFerme" style="display:block;margin:0 auto;border:2px solid #0D1E3D;background:#0D1E3D;color:#fff;padding:13px 22px;font-size:17px;font-weight:800;cursor:pointer;min-height:52px">Fermer, je lirai plus tard</button>' +
      '</div>';
    document.body.appendChild(v);
    function fermer(){ try { localStorage.setItem(cle,'1'); } catch(e){} if (v.parentNode) v.parentNode.removeChild(v); }
    document.getElementById('gazetteFerme').onclick = fermer;
    v.querySelectorAll('[data-gazette]').forEach(function(a){ a.addEventListener('click', function(){ try { localStorage.setItem(cle,'1'); } catch(e){} }); });
    v.addEventListener('click', function(e){ if (e.target === v) fermer(); });
    document.addEventListener('keydown', function esc(e){ if (e.key === 'Escape') { fermer(); document.removeEventListener('keydown', esc); } });
  }
  if (window.NTURF_MOI) window.NTURF_MOI.then(afficher).catch(function(){});
})();

/* Alerte nouvel audio Audioprono (30/12/2026, Bruno) : quand un audio du
   jour n'a pas encore été vu sur cet appareil, les boutons audio et
   l'onglet Audioprono du menu passent en doré soutenu avec pastille
   « Nouveau » et bascule douce, respiration lente entre doré et bleu
   marine, jamais de clignotement rapide. L'alerte s'éteint dès que la
   page Audioprono est ouverte ou un audio écouté, choix gardé sur
   l'appareil. Si l'appareil réduit les animations, couleur fixe. */
(function(){
  var STATIQUES = [
    { id:'statique-2026-12-30-pontchateau', jour:'2026-12-30', maj:'2026-12-30 06:40:00' },
    { id:'statique-2026-12-30-coup-de-poker', jour:'2026-12-30', maj:'2026-12-30 06:50:00' },
    { id:'statique-2026-12-30-quinte-selection', jour:'2026-12-30', maj:'2026-12-30 08:45:00' },
    { id:'statique-2026-12-30-flash-herve-patricia', jour:'2026-12-30', maj:'2026-12-30 08:47:00' },
    { id:'statique-2026-12-30-derniere-minute-herve-patricia', jour:'2026-12-30', maj:'2026-12-30 13:51:00' },
    { id:'statique-2026-12-31-flash-herve-patricia', jour:'2026-12-31', maj:'2026-12-31 09:32:00' },
    { id:'statique-2026-12-31-derniere-minute-herve-patricia', jour:'2026-12-31', maj:'2026-12-31 12:00:00' },
    { id:'statique-2027-01-01-flash-herve-patricia', jour:'2027-01-01', maj:'2027-01-01 09:32:00' }
  ];
  function jourParis(){
    try { return new Intl.DateTimeFormat('fr-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); }
    catch(e){ var d=new Date(); return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2); }
  }
  function cle(a){ return a.jour + '|' + (a.maj || '') + '|' + a.id; }
  function dernier(liste){
    var jour = jourParis(), best = null;
    liste.forEach(function(a){
      if (!a || a.jour !== jour) return;
      if (!best || cle(a) > cle(best)) best = a;
    });
    return best;
  }
  function peindre(actif){
    document.querySelectorAll('a[href="/herve-et-patricia"], a[href="/herve-et-patricia.html"]').forEach(function(a){
      a.classList.toggle('nt-audio-nouveau', !!actif);
      var p = a.querySelector('.nt-audio-pastille');
      if (actif && !p) {
        p = document.createElement('span');
        p.className = 'nt-audio-pastille'; p.textContent = 'Nouveau';
        a.appendChild(document.createTextNode(' ')); a.appendChild(p);
      } else if (!actif && p) { p.remove(); }
    });
  }
  var st = document.createElement('style');
  st.textContent = [
    'a.nt-audio-nouveau{background:#C9960C!important;color:#0D1E3D!important;border-color:#0D1E3D!important;animation:ntAudioRespiration 2.8s ease-in-out infinite}',
    '@keyframes ntAudioRespiration{0%,100%{background-color:#C9960C;color:#0D1E3D}50%{background-color:#1A2F58;color:#fff}}',
    '.nt-audio-pastille{display:inline-block;background:#0D1E3D;color:#F3C94C;border:1px solid #F3C94C;padding:0 6px;margin-left:4px;font-size:.72em;font-weight:800;letter-spacing:.04em;vertical-align:middle;white-space:nowrap}',
    '@media (prefers-reduced-motion: reduce){a.nt-audio-nouveau{animation:none;background:#C9960C!important;color:#0D1E3D!important}}'
  ].join('\n');
  document.head.appendChild(st);
  function appliquer(liste){
    var d = dernier(liste);
    if (!d) { peindre(false); return; }
    var vu = '';
    try { vu = localStorage.getItem('nt_audio_vu') || ''; } catch(e){}
    var surPageAudio = /\/herve-et-patricia(\.html)?$/.test(location.pathname);
    if (surPageAudio) {
      try { localStorage.setItem('nt_audio_vu', cle(d)); } catch(e){}
      peindre(false);
      document.querySelectorAll('audio').forEach(function(audio){
        audio.addEventListener('play', function(){
          try { localStorage.setItem('nt_audio_vu', cle(d)); } catch(e){}
          peindre(false);
        });
      });
      return;
    }
    peindre(vu !== cle(d));
  }
  appliquer(STATIQUES);
  fetch('/api/audio-herve', { credentials:'same-origin' })
    .then(function(r){ return r.json(); })
    .then(function(d){
      var deposes = (d && d.audios ? d.audios : []).map(function(a){
        return { id:'depose-' + a.id, jour:a.jour || (a.maj || '').slice(0,10), maj:a.maj || '' };
      });
      appliquer(STATIQUES.concat(deposes));
    })
    .catch(function(){});
})();
