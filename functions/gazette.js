// GAZETTE DU TURF N-TURF (27/12/2026, Bruno) : UN seul journal, trois visions
// (Courses doré, Pros bleu marine, Écuries vert profond), à feuilleter page par
// page et à imprimer à la maison. Contenu = les trois journaux automatiques du
// jour déjà publiés dans le Journal (données réelles du site, aucune méthode,
// aucune source, aucune promesse). Page 1 : la une. Pages 2-4 : chaque vision.
import { initDb } from './_auth.js';
import { prepJournal, billetsPublies, lienBillet } from './_journal.js';
import { assurerRecapJournal } from './_recap_journal.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const dateLongue = () => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  return `${JOURS[d.getDay()]} ${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()}`;
};
const titreUne = (b) => {
  const m = String((b && b.texte) || '').match(/<h2>([\s\S]*?)<\/h2>/);
  return m ? m[1].replace(/<[^>]+>/g, '') : (b ? b.titre.replace(/^[^—]+—\s*/, '') : '');
};

const VISIONS = [
  { type: 'recap', classe: '', nom: '🏇 Le Journal des Courses', accroche: 'Favoris du matin, Quinté+, ticket et cheval du jour. Hier, l’arrivée a parlé.', page: 2 },
  { type: 'recap-pro', classe: 'pro', nom: '🐴 Le Journal des Pros', accroche: 'Entraîneurs, drivers, jockeys, éleveurs et chevaux en vue, hier et aujourd’hui.', page: 3 },
  { type: 'recap-manager', classe: 'manager', nom: '🐎 Le Journal des Écuries', accroche: 'Montes des joueurs, cœurs des joueurs, trésoreries et vie de Turf Manager.', page: 4 },
];

const CSS = `
.gz-barre{position:sticky;bottom:10px;z-index:50;display:flex;gap:8px;justify-content:center;align-items:center;flex-wrap:wrap;margin:16px auto 6px;max-width:1120px}
.gz-barre button,.gz-barre a{border:2px solid #0D1E3D;background:#0D1E3D;color:#fff;font-weight:900;font-size:16px;padding:12px 18px;cursor:pointer;text-decoration:none;min-height:52px}
.gz-barre button[disabled]{opacity:.35;cursor:default}
.gz-barre .gz-num{background:#fff;color:#0D1E3D;cursor:default}
.gz-barre .gz-print{background:#A87C06;border-color:#A87C06}
.gz-onglets{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin:12px 0}
.gz-onglets button{font-weight:900;padding:10px 14px;border:2px solid #0D1E3D;background:#fff;color:#0D1E3D;cursor:pointer;font-size:15px;min-height:48px}
.gz-onglets button.on{background:#0D1E3D;color:#fff}
.gz-onglets button.on.pronos{background:#A87C06;border-color:#A87C06}
.gz-onglets button.on.pro{background:#1A2F58;border-color:#1A2F58}
.gz-onglets button.on.manager{background:#1E4D2E;border-color:#1E4D2E}
.gz-page{display:none}
.gz-page.on{display:block;animation:gzTourne .35s ease}
@keyframes gzTourne{from{opacity:0;transform:translateX(26px)}to{opacity:1;transform:none}}
.gz-feuille{background:#fffdf6;border:1px solid #D8C58A;box-shadow:0 14px 34px rgba(13,30,61,.16);padding:20px 22px 26px;margin:0 auto;max-width:1120px}
.gz-pied{display:flex;justify-content:space-between;border-top:3px double #0D1E3D;margin-top:20px;padding-top:8px;font-family:Georgia,serif;font-style:italic;color:#33496E;font-size:14px}
@media print{
  header,nav,footer,.gz-barre,.gz-onglets,#chatflot,.chatflot,.banniere-partenaire{display:none!important}
  body{background:#fff!important}
  main{padding:0!important;margin:0!important;max-width:none!important}
  .gz-page{display:block!important;page-break-after:always;break-after:page}
  .gz-page:last-of-type{page-break-after:auto;break-after:auto}
  .gz-feuille{box-shadow:none;border:0;max-width:none;padding:0}
  a{color:#0D1E3D!important;text-decoration:none!important}
  @page{margin:12mm}
}`;

const JS = `
(function(){
  var pages=[].slice.call(document.querySelectorAll('.gz-page'));
  var onglets=[].slice.call(document.querySelectorAll('.gz-onglets button'));
  var num=document.getElementById('gzNum'),prec=document.getElementById('gzPrec'),suiv=document.getElementById('gzSuiv');
  var i=0;
  function montrer(n,defiler){
    i=Math.max(0,Math.min(pages.length-1,n));
    pages.forEach(function(p,k){p.classList.toggle('on',k===i);});
    onglets.forEach(function(o,k){o.classList.toggle('on',k===i);});
    num.textContent='Page '+(i+1)+' / '+pages.length;
    prec.disabled=i===0; suiv.disabled=i===pages.length-1;
    try{history.replaceState(null,'','#p'+(i+1));}catch(e){}
    if(defiler)document.getElementById('gzDebut').scrollIntoView({behavior:'smooth',block:'start'});
  }
  prec.onclick=function(){montrer(i-1,true);};
  suiv.onclick=function(){montrer(i+1,true);};
  onglets.forEach(function(o,k){o.onclick=function(){montrer(k,true);};});
  document.addEventListener('keydown',function(e){
    if(e.key==='ArrowRight')montrer(i+1,true);
    if(e.key==='ArrowLeft')montrer(i-1,true);
  });
  var x0=null;
  document.addEventListener('touchstart',function(e){x0=e.touches[0].clientX;},{passive:true});
  document.addEventListener('touchend',function(e){
    if(x0===null)return;
    var dx=e.changedTouches[0].clientX-x0; x0=null;
    if(dx<-60)montrer(i+1,true); else if(dx>60)montrer(i-1,true);
  },{passive:true});
  document.getElementById('gzPrint').onclick=function(){window.print();};
  var m=location.hash.match(/^#p(\\d+)$/);
  montrer(m?parseInt(m[1],10)-1:0,false);
})();`;

export async function onRequestGet({ env }) {
  const html = (s, code = 200) => new Response(s, { status: code, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=120' } });
  let billets = [];
  if (env.DB) {
    try {
      await initDb(env.DB); await prepJournal(env.DB);
      await assurerRecapJournal(env.DB);
      billets = await billetsPublies(env.DB);
    } catch (e) { billets = []; }
  }
  const parType = {};
  for (const v of VISIONS) parType[v.type] = billets.find((b) => b.type === v.type) || null;
  const date = dateLongue();

  const une = `<div class="gz-feuille">
    <div class="gazette-mast" style="margin-top:0"><div class="gm-date"><span>N-TURF</span><span>${esc(date)}</span><span>Gratuit</span></div>
    <h1>📰 Gazette du Turf</h1>
    <div class="gm-devise">Un seul journal, trois visions : la passion du cheval, avant tout.</div></div>
    <div class="gazette-front">${VISIONS.map((v) => {
      const b = parType[v.type];
      return `<a class="gazette-card ${v.classe}" href="#p${v.page}" data-gz="${v.page - 1}"><small>${v.nom} · page ${v.page}</small><h2>${esc(b ? titreUne(b) : v.nom.replace(/^[^ ]+ /, ''))}</h2><p>${v.accroche}</p><strong>Tourner la page →</strong></a>`;
    }).join('')}</div>
    <p style="font-family:Georgia,serif;font-size:18px;line-height:1.55;color:#24365C;text-align:center">Pronostics, professionnels et écuries réunis dans un même journal, chaque matin. Feuilletez avec les boutons, les flèches du clavier ou le doigt — et imprimez-le à la maison si vous voulez le garder sous la main.</p>
    <div class="gz-pied"><span>Gazette du Turf N-TURF</span><span>Page 1 · La une</span></div>
  </div>`;

  const pagesVisions = VISIONS.map((v) => {
    const b = parType[v.type];
    const corps = b
      ? `<article class="billet"><div class="txt">${b.texte}</div></article><p class="gazette-signature"><a href="${lienBillet(b)}">Ce journal dans le Journal N-TURF →</a></p>`
      : `<section class="card"><p class="empty">Ce journal arrive dans la matinée, revenez dans un instant.</p></section>`;
    return `<div class="gz-feuille">
      <div class="gazette-mast" style="margin-top:0"><div class="gm-date"><span>Gazette du Turf</span><span>${esc(date)}</span><span>Page ${v.page}</span></div>
      <h1 style="font-size:clamp(30px,5vw,48px)">${v.nom}</h1></div>
      ${corps}
      <div class="gz-pied"><span>Gazette du Turf N-TURF — ${esc(date)}</span><span>Page ${v.page} / 4</span></div>
    </div>`;
  });

  const corps = `<div class="gazette-page" id="gzDebut">
    <nav class="gz-onglets" aria-label="Sommaire de la Gazette">
      <button type="button">📰 La une</button>
      <button type="button" class="pronos">🏇 Courses</button>
      <button type="button" class="pro">🐴 Pros</button>
      <button type="button" class="manager">🐎 Écuries</button>
    </nav>
    <section class="gz-page">${une}</section>
    ${pagesVisions.map((p) => `<section class="gz-page">${p}</section>`).join('\n')}
    <div class="gz-barre">
      <button type="button" id="gzPrec">◀ Page précédente</button>
      <button type="button" class="gz-num" id="gzNum" disabled>Page 1 / 4</button>
      <button type="button" id="gzSuiv">Page suivante ▶</button>
      <button type="button" class="gz-print" id="gzPrint">🖨 Imprimer / PDF</button>
    </div>
    <p class="note2" style="text-align:center">Un seul journal, trois visions, chaque matin sur N-TURF. <a href="/journal">Tous les billets du Journal</a></p>
  </div>`;

  return html(`<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Gazette du Turf N-TURF — le journal du jour, à feuilleter et imprimer</title>
<meta name="description" content="La Gazette du Turf N-TURF : un seul journal, trois visions — courses et pronostics, professionnels, écuries Turf Manager. À feuilleter chaque matin et à imprimer à la maison.">
<link rel="canonical" href="https://n-turf.net/gazette">
<meta property="og:title" content="Gazette du Turf N-TURF">
<meta property="og:description" content="Un seul journal, trois visions : la passion du cheval, avant tout.">
<meta property="og:image" content="https://n-turf.net/banniere.png">
<meta name="theme-color" content="#0D1E3D">
<link rel="manifest" href="/manifest.webmanifest?v=2">
<link rel="icon" href="/icone-nturf-192.png">
<link rel="stylesheet" href="/nturf.css?v=20261227gazette4">
<style>.billet .txt{line-height:1.6;overflow-wrap:anywhere}${CSS}</style></head>
<body data-page="gazette">
<main>
${corps}
</main>
<script src="/site.js?v=20261227gazette4"></script>
<script>${JS}
document.querySelectorAll('[data-gz]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();var n=parseInt(a.getAttribute('data-gz'),10);var b=document.querySelectorAll('.gz-onglets button')[n];if(b)b.click();});});
</script>
</body>
</html>`);
}
