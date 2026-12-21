// Turf Manager (21/12/2026, Bruno) : la couleur du grade sur les noms d'écurie et les pseudos, partout dans le jeu, sans texte.
// Fer de bronze, Fer d'argent, Fer d'or, Sabot de platine, Sabot de diamant (fortune globale en fers à cheval).
(function(){
  var COUL = { bronze: '#A0612A', argent: '#6E7B87', or: '#B8860B', platine: '#2E86AB', diamant: '#7B3FC4' };
  var G = null, t = null;
  var SAUF = { BUTTON: 1, INPUT: 1, TEXTAREA: 1, SELECT: 1, OPTION: 1, SCRIPT: 1, STYLE: 1, TITLE: 1, H1: 1, NAV: 1 };
  function peindre(){
    t = null; if (!G) return;
    var main = document.querySelector('main') || document.body;
    var L = main.querySelectorAll('b, span, strong, td, a, div, small');
    for (var i = 0; i < L.length; i++) {
      var el = L[i];
      if (el.children.length || el.hasAttribute('data-tmg') || SAUF[el.tagName] || el.closest('nav,button,.navh')) continue;
      var txt = (el.textContent || '').replace(/^[\s🤖]+|\s+$/g, '');
      if (txt.length < 2 || txt.length > 42) continue;
      var g = G[txt];
      if (g && COUL[g]) { el.style.color = COUL[g]; el.style.fontWeight = el.style.fontWeight || '700'; el.setAttribute('data-tmg', g); }
    }
  }
  function plus_tard(){ if (!t) t = setTimeout(peindre, 150); }
  fetch('/api/ecurie/grades', { credentials: 'same-origin' }).then(function(r){ return r.ok ? r.json() : null; }).then(function(d){
    if (!d || !d.grades) return;
    G = d.grades; peindre();
    try { new MutationObserver(plus_tard).observe(document.querySelector('main') || document.body, { childList: true, subtree: true }); } catch (e) {}
  }).catch(function(){});
})();
