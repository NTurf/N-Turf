// Outil d'écriture des fiches cheval sur UNE course donnée (11/12/2026) — même fonctionnement que « Mes fiches chevaux » :
// on choisit le cheval, son statut, puis commentaire, Pour et Contre avec un petit éditeur (gras, italique, liste).
// Utilisé par l'Analyse Quinté d'Hippodrome (course = le Quinté+ du jour).
(function(){
  var CSS = '.fce .pls{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}.fce .pls button{min-height:40px;padding:0 12px;border-radius:10px;border:1.5px solid #1E5BB5;background:#fff;color:#1E5BB5;font-weight:700;cursor:pointer}.fce .pls button.on{background:#1E5BB5;color:#fff}' +
    '.fce select{width:100%;height:46px;border:1.5px solid #C3D0E6;border-radius:10px;padding:0 10px;font-size:16px;color:#0D1E3D;background:#fff;margin:0 0 10px}' +
    '.fce .tbx{display:flex;gap:4px;padding:5px;background:#F3F6FC;border:1.5px solid #C3D0E6;border-bottom:0;border-radius:10px 10px 0 0}.fce .tbx button{width:44px;height:34px;border:1px solid #C3D0E6;background:#fff;border-radius:8px;color:#0D1E3D;font-weight:800;cursor:pointer}' +
    '.fce .edx{text-align:left;min-height:150px;border:1.5px solid #C3D0E6;border-radius:0 0 10px 10px;padding:10px 12px;font-size:16px;line-height:1.5;color:#0D1E3D;background:#fff;outline:none;margin:0 0 12px;overflow:auto}' +
    '.fce .edx.pc{min-height:110px}.fce .edx:focus{border-color:#1E5BB5}.fce .edx:empty:before{content:attr(data-ph);color:#7586A3}' +
    '.fce .pc2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}@media(max-width:620px){.fce .pc2{grid-template-columns:1fr}}' +
    '.fce .lb{font-weight:700;font-size:15px;display:block;margin:0 0 4px}.fce .enr{width:100%;height:50px;border:0;border-radius:12px;background:#1E5BB5;color:#fff;font-weight:800;font-size:16px;cursor:pointer}' +
    '.fce .act{display:flex;gap:14px;font-size:14px;margin:-4px 0 10px}.fce h3{color:#1E5BB5;font-size:17px;margin:18px 0 6px}';
  var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  var E = function(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  var ST = [['', 'Aucun'], ['base', 'Base'], ['chance', 'Chance'], ['outsider', 'Outsider'], ['ecarte', 'Écarté']];
  var TB = function(id, it){ return '<div class="tbx" data-for="' + id + '"><button type="button" data-c="bold" aria-label="Gras">G</button>' + (it ? '<button type="button" data-c="italic" aria-label="Italique"><i>I</i></button>' : '') + '<button type="button" data-c="insertUnorderedList" aria-label="Liste à puces">•</button></div>'; };

  // o : { qui, jour: 'AAAA-MM-JJ', r, c, anciens: { n: texte déjà écrit autrement } }
  function monter(el, o){
    var CRS = null, MES = [], STT = '', $ = function(k){ return el.querySelector('[data-k="' + k + '"]'); };
    el.className = (el.className + ' fce').trim();
    el.innerHTML = '<span class="lb">Cheval</span><select data-k="n"><option>Chargement…</option></select>' +
      '<span class="lb">Statut</span><div class="pls" data-k="st"></div>' +
      '<span class="lb">Mon commentaire</span>' + TB('com', true) + '<div class="edx" data-k="com" contenteditable="true" data-ph="Ton avis sur ce cheval…"></div>' +
      '<div class="pc2"><div><span class="lb" style="color:#1E8A4C">Pour</span>' + TB('pour') + '<div class="edx pc" data-k="pour" contenteditable="true" data-ph="Ses atouts (facultatif)"></div></div>' +
      '<div><span class="lb" style="color:#B4530A">Contre</span>' + TB('contre') + '<div class="edx pc" data-k="contre" contenteditable="true" data-ph="Ses points faibles (facultatif)"></div></div></div>' +
      '<button type="button" class="enr" data-k="enr">Enregistrer la fiche de ce cheval</button><p class="msg" data-k="msg"></p>' +
      '<h3>Mes fiches de cette course</h3><div data-k="mes"><p class="empty">Aucune fiche pour l\'instant.</p></div>';
    var msg = function(t, ok){ var m = $('msg'); m.className = 'msg ' + (ok ? 'ok' : 'err'); m.textContent = t || ''; };
    el.querySelectorAll('.tbx').forEach(function(t){ t.addEventListener('mousedown', function(e){ e.preventDefault(); }); t.onclick = function(e){ var b = e.target.closest('button[data-c]'); if (!b) return; $(t.getAttribute('data-for')).focus(); document.execCommand(b.getAttribute('data-c'), false, null); }; });
    el.querySelectorAll('.edx').forEach(function(ed){ ed.addEventListener('paste', function(e){ e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain')); }); });
    function statuts(){ $('st').innerHTML = ST.map(function(x){ return '<button type="button" data-v="' + x[0] + '"' + (x[0] === STT ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join(''); }
    $('st').onclick = function(e){ var b = e.target.closest('button[data-v]'); if (b) { STT = b.getAttribute('data-v'); statuts(); } };
    var fiche = function(n){ return MES.find(function(f){ return f.n === +n; }); };
    function options(){
      var cur = $('n').value, P = Object.keys(CRS.partants).map(Number).sort(function(a, b){ return a - b; });
      $('n').innerHTML = P.map(function(n){ var p = CRS.partants[n]; return '<option value="' + n + '">' + n + ' · ' + E(p.nom) + (p.nonp ? ' (non partant)' : '') + (fiche(n) ? '  ✓' : '') + '</option>'; }).join('');
      if (cur && CRS.partants[cur]) $('n').value = cur;
    }
    function cheval(){
      var n = +$('n').value, f = fiche(n) || {}, a = (o.anciens || {})[n];
      STT = f.statut || ''; statuts();
      $('com').innerHTML = f.com || (a ? E(a).replace(/\n/g, '<br>') : ''); $('pour').innerHTML = f.pour || ''; $('contre').innerHTML = f.contre || ''; msg('');
    }
    $('n').onchange = cheval;
    function mes(garder){
      return fetch('/api/fc?qui=' + encodeURIComponent(o.qui) + '&jour=' + o.jour + '&courses=' + o.r + '-' + o.c, {credentials:'same-origin', cache:'no-store'}).then(function(r){ return r.json(); }).then(function(D){
        MES = (D.fiches || []).filter(function(f){ return f.r === o.r && f.c === o.c; });
        var I = (D.infos || {})[o.r + '-' + o.c]; if (I) CRS = I;
        if (!CRS) { $('n').innerHTML = '<option value="">Partants indisponibles</option>'; return; }
        options(); if (!garder) cheval();
        $('mes').innerHTML = MES.length ? MES.map(function(f){ return NTFC.carte(f.n, CRS.partants[f.n], f, CRS.galop) + '<div class="act"><a href="#" data-m="' + f.n + '">Modifier</a><a href="#" data-s="' + f.n + '" style="color:#b3121f">Supprimer</a></div>'; }).join('') : '<p class="empty">Aucune fiche pour l\'instant.</p>';
      });
    }
    $('mes').onclick = function(e){
      var a = e.target.closest('a[data-m],a[data-s]'); if (!a) return; e.preventDefault();
      if (a.hasAttribute('data-m')) { $('n').value = a.getAttribute('data-m'); cheval(); el.scrollIntoView({behavior:'smooth'}); return; }
      if (!confirm('Supprimer cette fiche ?')) return;
      fetch('/api/fc', {method:'POST', credentials:'same-origin', headers:{'content-type':'application/json'}, body: JSON.stringify({ action:'supprimer', qui: o.qui, jour: o.jour, r: o.r, c: o.c, n: +a.getAttribute('data-s') })}).then(function(r){ return r.json(); }).then(function(x){ if (x.ok) mes(true); else alert(x.erreur || 'Erreur.'); });
    };
    $('enr').onclick = function(){
      if (!CRS || !$('n').value) { msg('Choisis le cheval.'); return; }
      msg('Enregistrement…', true);
      fetch('/api/fc', {method:'POST', credentials:'same-origin', headers:{'content-type':'application/json'}, body: JSON.stringify({ qui: o.qui, jour: o.jour, r: o.r, c: o.c, n: +$('n').value, statut: STT, com: $('com').innerHTML, pour: $('pour').innerHTML, contre: $('contre').innerHTML })})
        .then(function(r){ return r.json(); }).then(function(x){
          if (!x.ok) { msg(x.erreur || 'Erreur.'); return; }
          // cheval suivant, pour enchaîner
          mes(true).then(function(){ var s = $('n'); if (s.selectedIndex < s.options.length - 1) s.selectedIndex++; cheval(); msg('✓ Fiche enregistrée. Cheval suivant : ' + s.options[s.selectedIndex].text, true); });
        }).catch(function(){ msg('Connexion impossible, réessaie.'); });
    };
    statuts(); mes();
  }
  window.FCE = { monter: monter };
})();
