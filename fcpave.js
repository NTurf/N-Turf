// Modèle de fiche pronostic toujours affiché sous le jeu en cours (12/12/2026) — même outil que la page Tickets du jour de Bruno.
// FCP.monter(id, { qui: () => 'v:…', jour: () => 'AAAA-MM-JJ', chevaux: () => [{r, c, n, lib}], cache: () => bool })
window.FCP = (function(){
  var ST = [['', 'Aucun'], ['base', 'Base'], ['chance', 'Chance'], ['outsider', 'Outsider'], ['ecarte', 'Écarté']];
  var E = function(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  var DEJA = {}; // fiches déjà écrites ce jour-là : 'R-C-N' → fiche
  var O = null;
  function iso(){ return O ? O.jour() : ''; }
  function charger(){ if (!O || !O.qui()) return Promise.resolve(); return fetch('/api/fc?mes=1&qui=' + encodeURIComponent(O.qui()) + '&jour=' + iso(), {credentials:'same-origin', cache:'no-store'}).then(function(r){ return r.json(); }).then(function(d){ DEJA = {}; (d.fiches || []).forEach(function(f){ DEJA[f.r + '-' + f.c + '-' + f.n] = f; }); }).catch(function(){}); }
  var TB = function(k, it){ return '<div class="tbx" data-for="' + k + '"><button type="button" data-c="bold" aria-label="Gras">G</button>' + '<button type="button" data-c="italic" aria-label="Italique"><i>I</i></button><button type="button" data-c="underline" aria-label="Souligné"><u>S</u></button>' + '<button type="button" data-c="insertUnorderedList" aria-label="Liste à puces">•</button></div>'; };
  // o.chevaux() → [{r, c, n, lib}] les chevaux du jeu en cours de saisie
  function monter(id, o){
    var el = document.getElementById(id); if (!el) return null; O = o;
    el.className = 'fbloc fce';
    // o.sansCom (Vitrine, 16/12/2026) : une seule case d'écriture, celle du jeu ; ici seulement le statut et Pour / Contre
    el.innerHTML = '<details open><summary><b>' + (o.sansCom ? 'Statut, Pour et Contre' : '✍ Fiche pronostic') + '</b> <small>(facultatif' + (o.sansCom ? '' : ' : statut, commentaire, Pour et Contre — elle s\'affiche avec ton jeu') + ')</small></summary>' +
      '<div class="pls" data-k="ch"></div><span class="lb">Statut</span><div class="pls" data-k="st"></div>' +
      '<div' + (o.sansCom ? ' hidden' : '') + '><span class="lb">Mon commentaire</span>' + TB('com', true) + '<div class="edx" data-k="com" contenteditable="true" spellcheck="true" lang="fr" data-ph="Ton avis sur ce cheval…"></div></div>' +
      '<div class="pc2"><div><span class="lb" style="color:#1E8A4C">Pour</span>' + TB('pour') + '<div class="edx pc" data-k="pour" contenteditable="true" spellcheck="true" lang="fr" data-ph="Ses atouts (facultatif)"></div></div>' +
      '<div><span class="lb" style="color:#B4530A">Contre</span>' + TB('contre') + '<div class="edx pc" data-k="contre" contenteditable="true" spellcheck="true" lang="fr" data-ph="Ses points faibles (facultatif)"></div></div></div></details>';
    var $k = function(k){ return el.querySelector('[data-k="' + k + '"]'); };
    var M = {}, CUR = null; // brouillons par cheval
    el.querySelectorAll('.tbx').forEach(function(t){ t.addEventListener('mousedown', function(e){ e.preventDefault(); }); t.onclick = function(e){ var b = e.target.closest('button[data-c]'); if (!b) return; $k(t.getAttribute('data-for')).focus(); document.execCommand(b.getAttribute('data-c'), false, null); }; });
    el.querySelectorAll('.edx').forEach(function(ed){ ed.addEventListener('paste', function(e){ e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain')); }); ed.addEventListener('input', garder); });
    function cle(x){ return x.r + '-' + x.c + '-' + x.n; }
    function garder(){ if (!CUR) return; var f = M[CUR] || (M[CUR] = {}); f.com = $k('com').innerHTML; f.pour = $k('pour').innerHTML; f.contre = $k('contre').innerHTML; }
    function statuts(){ var f = (CUR && M[CUR]) || {}; $k('st').innerHTML = ST.map(function(x){ return '<button type="button" data-v="' + x[0] + '"' + (x[0] === (f.statut || '') ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join(''); }
    $k('st').onclick = function(e){ var b = e.target.closest('button[data-v]'); if (!b || !CUR) return; (M[CUR] || (M[CUR] = {})).statut = b.getAttribute('data-v'); statuts(); };
    function choisir(k){
      garder(); CUR = k;
      if (k && !M[k]) { var d = DEJA[k]; M[k] = d ? { statut: d.statut || '', com: d.com || '', pour: d.pour || '', contre: d.contre || '' } : {}; }
      var f = (k && M[k]) || {};
      $k('com').innerHTML = f.com || ''; $k('pour').innerHTML = f.pour || ''; $k('contre').innerHTML = f.contre || '';
      el.querySelectorAll('[data-k="ch"] button').forEach(function(b){ b.classList.toggle('on', b.getAttribute('data-c') === k); });
      statuts();
    }
    $k('ch').onclick = function(e){ var b = e.target.closest('button[data-c]'); if (b) choisir(b.getAttribute('data-c')); };
    function maj(){
      var L = o.chevaux().filter(function(x){ return x.r && x.c && x.n; });
      // 12/12/2026 : le modèle de fiche reste toujours affiché ; les chevaux du jeu apparaissent en haut dès qu'ils sont saisis
      $k('ch').innerHTML = L.length ? L.map(function(x){ return '<button type="button" data-c="' + cle(x) + '">' + E(x.lib || ('N° ' + x.n)) + '</button>'; }).join('') : '<p class="fvide">Choisis ou tape tes chevaux : leur fiche se remplit ici.</p>';
      el.hidden = !!(o.cache && o.cache());
      el.classList.toggle('off', !L.length);
      var k = L.some(function(x){ return cle(x) === CUR; }) ? CUR : (L[0] ? cle(L[0]) : null);
      if (k !== CUR || !L.length) choisir(k); else el.querySelectorAll('[data-k="ch"] button').forEach(function(b){ b.classList.toggle('on', b.getAttribute('data-c') === k); });
    }
    // enregistre les fiches remplies des chevaux du jeu (au moment où le jeu est ajouté ou publié)
    function enregistrer(){
      garder();
      var L = o.chevaux().filter(function(x){ return x.r && x.c && x.n; }), P = [];
      L.forEach(function(x){
        var k = cle(x), f = M[k]; if (!f) return;
        var vide = !f.statut && !String(f.com || '').replace(/<[^>]*>|&nbsp;|\s/g, '') && !String(f.pour || '').replace(/<[^>]*>|&nbsp;|\s/g, '') && !String(f.contre || '').replace(/<[^>]*>|&nbsp;|\s/g, '');
        if (vide && !DEJA[k]) return;
        P.push(fetch('/api/fc', {method:'POST', credentials:'same-origin', headers:{'content-type':'application/json'}, body: JSON.stringify(vide ? { action:'supprimer', qui: O.qui(), jour: iso(), r: x.r, c: x.c, n: x.n } : { qui: O.qui(), jour: iso(), r: x.r, c: x.c, n: x.n, statut: f.statut || '', com: f.com || '', pour: f.pour || '', contre: f.contre || '' })})
          .then(function(r){ return r.json(); }).then(function(rep){ if (rep.ok) { if (vide) delete DEJA[k]; else DEJA[k] = { statut: f.statut, com: f.com, pour: f.pour, contre: f.contre }; } return rep; }));
      });
      return Promise.all(P).then(function(R){ var e = R.filter(function(x){ return x && !x.ok; })[0]; return e ? (e.erreur || 'Fiche non enregistrée.') : ''; });
    }
    function vider(){ M = {}; CUR = null; maj(); }
    // les chevaux d'une course qui ont déjà une fiche (pour refaire le jeu d'une fiche restée sans jeu)
    function nums(r, c){ return Object.keys(DEJA).filter(function(k){ return k.indexOf(r + '-' + c + '-') === 0; }).map(function(k){ return +k.split('-')[2]; }).sort(function(a, b){ return a - b; }); }
    return { maj: maj, enregistrer: enregistrer, vider: vider, nums: nums };
  }
  return { monter: monter, charger: charger };
})();

