import { initDb, lireContenu } from '../_auth.js';
import { BASE, get, trouverReunion } from '../_pmu.js';

// Archive PUBLIQUE des arrivées et rapports, une page par jour (lisible par Google, sans inscription).
// /arrivees → la liste des jours ; /arrivees/2026-11-24 → le compte rendu de ce jour.
// Seuls les 3 premiers de la synthèse N-TURF sont montrés (le reste est réservé aux membres).
// 21/12/2026 (refus AdSense « contenu à faible valeur ») : chaque course devient un vrai compte rendu —
// nom et conditions de la course, noms des chevaux, drivers/jockeys, entraîneurs, réduction kilométrique,
// phrases rédigées par le site, bilan de la journée. Les détails viennent du programme PMU, lus UNE fois par jour
// d'archive puis gardés en version compacte (clé « cr2-AAAA-MM-JJ ») : aucune relecture en boucle.
// Jamais de reprise des commentaires de course du PMU (texte d'un tiers) : toutes les phrases sont écrites ici.

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (v) => { const n = Number(v); return n > 0 ? n.toFixed(2).replace('.', ',') + ' €' : esc(v); };
const iso = (d) => String(d || '').split('/').reverse().join('-');
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
function frLong(j) { const [a, m, d] = j.split('-').map(Number); const t = new Date(Date.UTC(a, m - 1, d, 12)); return `${JOURS[t.getUTCDay()]} ${d}${d === 1 ? 'er' : ''} ${MOIS[m - 1]} ${a}`; }
const num = (c) => parseInt(String(c).replace(/\D/g, ''), 10) || 0;
const milliers = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');

// « PRIX DE MONTIGNAC-CHARENTE » → « Prix de Montignac-Charente »
const PETITS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'sur', 'a', 'au', 'aux']);
function titre(s) {
  return String(s || '').toLowerCase().replace(/[a-zà-ÿ]+/g, (m, i, all) => {
    const avant = all.slice(0, i);
    if (i > 0 && PETITS.has(m) && !/[-']$/.test(avant)) return m;
    if (/d'$|l'$/.test(avant) && m.length) return m.charAt(0).toUpperCase() + m.slice(1);
    return m.charAt(0).toUpperCase() + m.slice(1);
  }).replace(/\b(D|L)'/g, (m, l, i) => (i > 0 ? l.toLowerCase() + "'" : m));
}
const DISC = { ATTELE: 'trot attelé', MONTE: 'trot monté', PLAT: 'plat', HAIE: 'haies', STEEPLECHASE: 'steeple-chase', CROSS: 'cross-country' };
const estTrot = (r) => /attel|mont/i.test(r.disc || '') && !/plat|haie|steeple|cross/i.test(r.disc || '');
function rk(ms) { if (!(ms > 0)) return ''; const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), t = Math.floor((ms % 1000) / 100); return `${m}'${String(s).padStart(2, '0')}"${t}`; }

// ---------- Détails PMU d'un jour d'archive (lus une fois, gardés en version compacte) ----------
async function detailsJour(db, jour, L) {
  const cle = 'cr2-' + jour;
  const r = await db.prepare('SELECT data, expire FROM pmu_cache WHERE cle = ?').bind(cle).first();
  if (r && r.expire > Date.now()) return JSON.parse(r.data);
  const [a, m, d] = jour.split('-');
  const D = d + m + a;
  let prog = null;
  try { prog = await get(`${BASE}/${D}`); } catch (e) { return r ? JSON.parse(r.data) : {}; }
  const reunions = (prog && prog.programme && prog.programme.reunions) || [];
  const out = {}; let manque = 0;
  await Promise.all(L.map(async (c) => {
    const reu = trouverReunion(reunions, c.h);
    const co = reu && (reu.courses || []).find((x) => x.numOrdre === num(c.c));
    if (!co) { manque++; return; }
    const R = reu.numOfficiel;
    let parts = null;
    try { parts = await get(`${BASE}/${D}/R${R}/C${co.numOrdre}/participants`); } catch (e) { manque++; }
    const P = (parts && parts.participants) || [];
    const fiche = (n) => { const p = P.find((x) => x.numPmu === Number(n)); return p ? { nom: p.nom || '', monte: (p.driver || p.jockey || '').trim(), entr: (p.entraineur || '').trim(), rk: p.reductionKilometrique || 0, pere: p.nomPere || '', age: p.age || 0, sexe: p.sexe || '' } : null; };
    const chev = {};
    for (const n of new Set([...(c.a || []).slice(0, 4), ...(c.s || []).slice(0, 3)])) { const f = fiche(n); if (f) chev[n] = f; }
    out[c.h + '|' + num(c.c)] = {
      lib: co.libelle || '', dist: co.distance || 0, disc: DISC[co.discipline] || String(co.discipline || '').toLowerCase(),
      prix: co.montantPrix || 0, partants: co.nombreDeclaresPartants || P.filter((x) => x.statut !== 'NON_PARTANT').length || 0,
      hippo: (reu.hippodrome && (reu.hippodrome.libelleLong || reu.hippodrome.libelleCourt)) || '', chev,
    };
  }));
  // jour passé et tout trouvé : gardé 10 ans (le ménage du cache n'efface que ce qui a expiré) ; sinon on réessaie dans 1 heure
  const passe = jour < new Date().toISOString().slice(0, 10);
  const ttl = passe && !manque ? 3650 * 86400000 : 3600000;
  try {
    await db.prepare('INSERT INTO pmu_cache (cle, data, expire) VALUES (?, ?, ?) ON CONFLICT(cle) DO UPDATE SET data = excluded.data, expire = excluded.expire')
      .bind(cle, JSON.stringify(out), Date.now() + ttl).run();
  } catch (e) { /* le cache n'est qu'une économie */ }
  return out;
}

// ---------- Rédaction ----------
const NOMB = ['', 'premier', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième'];
function phraseCourse(c, det, i) {
  const a = (c.a || []).slice(0, 4), s = (c.s || []).map(Number);
  const ch = (det && det.chev) || {};
  const nom = (n) => (ch[n] && ch[n].nom ? `${ch[n].nom} (n°${n})` : `le n°${n}`);
  const trot = det ? estTrot(det) : /trot/i.test(c.di || '');
  const g = ch[a[0]];
  let t = '';
  if (g) {
    const pilote = g.monte ? (trot && !/mont/i.test(det.disc) ? `, mené par ${g.monte}` : `, sous la selle de ${g.monte}`) : '';
    const entr = g.entr && g.entr !== g.monte ? ` et entraîné par ${g.entr}` : (g.entr ? `, qui l'entraîne aussi,` : '');
    const temps = trot && g.rk ? ` en ${rk(g.rk)} de réduction kilométrique` : '';
    const debut = [`Victoire de ${nom(a[0])}`, `${nom(a[0])} s'impose`, `C'est ${nom(a[0])} qui l'emporte`][i % 3];
    t = `${debut}${pilote}${entr}${temps}.`;
  } else {
    t = `Victoire du n°${a[0]}.`;
  }
  if (a.length >= 3) t += ` ${['Il devance', 'Suivent', 'Derrière lui :'][i % 3]} ${nom(a[1])} et ${nom(a[2])}${a[3] ? `, ${nom(a[3])} complétant le quatuor` : ''}.`;
  if (Number(c.g) > 0) t += Number(c.g) >= 20 ? ` Une surprise au rapport : ${eur(c.g)} le simple gagnant.` : Number(c.g) < 3 ? ` Le favori n'a pas déçu (${eur(c.g)} le simple gagnant).` : '';
  if (s.length) {
    const r = s.indexOf(Number(a[0])) + 1;
    const dans3 = a.slice(0, 3).filter((n) => s.includes(Number(n))).length;
    if (r >= 1 && r <= 3) t += ` La synthèse N-TURF avait placé le gagnant en ${NOMB[r]} position.`;
    else if (r > 3) t += ` Le gagnant figurait dans la sélection N-TURF (${NOMB[r] || r + 'e'} choix).`;
    else t += ' Le gagnant ne figurait pas dans la sélection N-TURF.';
    if (dans3 === 3 && a.length >= 3) t += ' Les trois premiers de l\'arrivée étaient tous dans la sélection.';
  }
  return t;
}

function blocCourse(c, det, i) {
  const a = (c.a || []).slice(0, 4), top3 = (c.s || []).slice(0, 3).map(Number);
  const ch = (det && det.chev) || {};
  const trot = det ? estTrot(det) : /trot/i.test(c.di || '');
  const cond = det ? [det.disc, det.dist ? milliers(det.dist) + ' m' : '', det.prix ? milliers(det.prix) + ' €' : '', det.partants ? det.partants + ' partants' : ''].filter(Boolean).join(' · ') : esc(c.di || '');
  let h = `<article class="cr"><h3><span class="cnum">${esc(c.c)}</span> ${det && det.lib ? esc(titre(det.lib)) : 'Course ' + num(c.c)}</h3>`;
  if (cond) h += `<p class="cond">${esc(cond)}</p>`;
  h += `<p class="recit">${esc(phraseCourse(c, det, i))}</p>`;
  h += `<table class="tarr"><thead><tr><th>Pl.</th><th>N°</th><th>Cheval</th><th>${trot ? 'Driver / Jockey' : 'Jockey'}</th><th>Entraîneur</th></tr></thead><tbody>`;
  a.forEach((n, k) => {
    const f = ch[n] || {};
    h += `<tr${top3.includes(Number(n)) ? ' class="nt"' : ''}><td>${k + 1}</td><td><b>${esc(n)}</b></td><td>${esc(f.nom || '—')}${trot && k === 0 && f.rk ? ` <small>${rk(f.rk)}</small>` : ''}</td><td>${esc(f.monte || '')}</td><td>${esc(f.entr || '')}</td></tr>`;
  });
  h += '</tbody></table>';
  if (top3.length) h += `<p class="selnt"><span>Les 3 premiers de la synthèse N-TURF</span> ${top3.map((n) => `<b class="${a.map(Number).includes(n) ? 'ok' : ''}">${n}</b>${ch[n] && ch[n].nom ? ' ' + esc(ch[n].nom) : ''}`).join(' · ')}</p>`;
  const p = c.p || [];
  const r = [['Simple gagnant', a[0], c.g], ['Simple placé', a[0], p[0]], ['Simple placé', a[1], p[1]], ['Simple placé', a[2], p[2]], ['Couplé gagnant', a.slice(0, 2).join('-'), c.cg], ['Trio', a.slice(0, 3).join('-'), c.t], ['Multi en 4', '', c.m4], ['Super 4', a.slice(0, 4).join('-'), c.s4]]
    .filter((x) => x[2] !== null && x[2] !== undefined && x[2] !== '' && Number(x[2]) !== 0);
  if (r.length) h += `<table class="rap"><caption>Rapports PMU</caption>${r.map((x) => `<tr><td>${esc(x[0])}${x[1] ? ' <small>' + esc(x[1]) + '</small>' : ''}</td><td>${eur(x[2])}</td></tr>`).join('')}</table>`;
  return h + '</article>';
}

function bilanJour(L, D) {
  const avecSel = L.filter((c) => (c.s || []).length);
  const g3 = avecSel.filter((c) => (c.s || []).slice(0, 3).map(Number).includes(Number((c.a || [])[0]))).length;
  const trio = avecSel.filter((c) => (c.a || []).length >= 3 && (c.a || []).slice(0, 3).every((n) => (c.s || []).map(Number).includes(Number(n)))).length;
  const gros = L.filter((c) => Number(c.g) > 0).sort((x, y) => Number(y.g) - Number(x.g))[0];
  const hippos = [...new Set(L.map((c) => c.h))];
  let t = `N-TURF a suivi ${L.length} course${L.length > 1 ? 's' : ''} ${hippos.length > 1 ? 'sur les hippodromes de ' + hippos.slice(0, -1).join(', ') + ' et ' + hippos.slice(-1) : 'à ' + hippos[0]}.`;
  if (avecSel.length) t += ` Sur les ${avecSel.length} course${avecSel.length > 1 ? 's' : ''} où la synthèse N-TURF était publiée, le gagnant figurait parmi ses trois premiers choix ${g3} fois, et les trois premiers de l'arrivée étaient tous dans la sélection ${trio} fois.`;
  if (gros) { const dg = D[gros.h + '|' + num(gros.c)], nm = dg && dg.chev && dg.chev[gros.a[0]] && dg.chev[gros.a[0]].nom; t += ` Plus gros rapport simple gagnant de la journée : ${eur(gros.g)} pour ${nm ? nm + ' (n°' + gros.a[0] + ')' : 'le n°' + gros.a[0]}, à ${gros.h} (${gros.c}).`; }
  return t;
}

const STYLE = `<style>
.filariane{font-size:14px;color:var(--soft);margin:12px 0 4px}.filariane a{color:var(--blue);text-decoration:none}
.bilan{background:#F3F6FC;border-left:4px solid var(--blue);border-radius:8px;padding:12px 14px;margin:12px 0;font-size:16px}
section.reu h2{color:var(--blue);border-bottom:2px solid var(--blue);padding-bottom:6px;margin:0 0 4px;font-size:22px}
section.reu .hp{color:var(--soft);font-size:14px;margin:0 0 6px}
article.cr{border-top:1px solid var(--line);padding:12px 0 14px}
article.cr h3{margin:0 0 2px;font-size:18px;color:var(--navy)}
.cnum{display:inline-block;background:var(--blue);color:#fff;border-radius:6px;padding:0 7px;font-size:14px;margin-right:4px;vertical-align:2px}
.cond{margin:0 0 6px;color:var(--soft);font-size:14px}
.recit{margin:6px 0 10px;line-height:1.55}
table.tarr{border-collapse:collapse;width:100%;font-size:14px;margin:4px 0 8px}
table.tarr th{background:#E6EEF9;color:var(--blue);text-align:left;font-weight:700;padding:5px 6px}
table.tarr td{padding:5px 6px;border-bottom:1px solid var(--line)}
table.tarr tr.nt td:first-child{box-shadow:inset 4px 0 0 #0D1E3D}
table.tarr small{color:var(--soft)}
.selnt{font-size:14px;margin:4px 0 8px;color:var(--soft)}.selnt span{display:block;font-weight:700;color:var(--blue)}
.selnt b{display:inline-block;min-width:24px;text-align:center;border:1px solid var(--blue);border-radius:5px;color:var(--blue)}.selnt b.ok{background:linear-gradient(180deg,#DBE7F6,#BFD2EC);border:2px solid #0D1E3D;box-shadow:inset 0 0 0 1px #0D1E3D;color:#0D1E3D}
table.rap caption{text-align:left;font-weight:700;color:var(--blue);padding:4px 0;font-size:14px}
table.rap small{color:var(--soft)}
details.annee{border:1.5px solid #C9960C;border-radius:12px;margin:10px 0;background:#fff;overflow:hidden}
details.annee>summary{cursor:pointer;list-style:none;padding:14px 16px;font-size:24px;font-weight:900;color:#0D1E3D;background:linear-gradient(180deg,#FFF8E1,#FDFBF4);display:flex;justify-content:space-between;align-items:center;min-height:56px}
details.annee>summary::-webkit-details-marker,details.moisd>summary::-webkit-details-marker{display:none}
details.annee>summary::after,details.moisd>summary::after{content:'▾';font-size:22px;color:#8A6408}
details.annee:not([open])>summary::after,details.moisd:not([open])>summary::after{content:'▸'}
details.annee>summary small{font-size:14px;font-weight:700;color:var(--soft)}
details.moisd{border-top:1px solid var(--line)}
details.moisd>summary{cursor:pointer;list-style:none;padding:12px 16px;font-size:19px;font-weight:800;color:var(--blue);display:flex;justify-content:space-between;align-items:center;min-height:50px}
details.moisd>summary small{font-size:13.5px;font-weight:700;color:var(--soft)}
.jours{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;padding:4px 14px 16px}
.jours a{display:flex;align-items:center;min-height:48px;padding:9px 13px;border:1.5px solid #C9D6EA;border-radius:10px;background:#F8FAFD;color:#0D1E3D;font-weight:700;text-decoration:none}
.jours a:hover{border-color:#C9960C;background:#FFF8E1}
.note{font-size:13px;color:var(--mute)}
@media (max-width:520px){.jours{grid-template-columns:1fr}table.tarr th:nth-child(5),table.tarr td:nth-child(5){display:none}}
</style>`;

function page(titreP, desc, canon, corps, ld) {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titreP)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="https://n-turf.net${canon}">
<meta property="og:title" content="${esc(titreP)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="https://n-turf.net/banniere.png">
<meta name="theme-color" content="#0D1E3D">
<link rel="manifest" href="/manifest.webmanifest?v=2">
<link rel="icon" href="/icone-nturf-192.png">
<link rel="stylesheet" href="/nturf.css?v=20261230audioalerte1">${STYLE}${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}</head>
<body data-page="arrivees">
<main>
${corps}
<section class="card"><h2>Envie d'aller plus loin ?</h2><p>Les membres voient chaque jour la synthèse complète, les tickets, les études, les concours et le Tchat. L'inscription est gratuite.</p><p><a class="btn" href="/inscription.html">S'inscrire gratuitement</a></p></section>
<p class="note">Jeu responsable : les paris sont interdits aux mineurs. Jouer comporte des risques (endettement, dépendance) : appelez le 09 74 75 13 13 (Joueurs Info Service, appel non surtaxé). Les pronostics publiés sont des avis et ne garantissent aucun gain.</p>
</main>
<script src="/site.js?v=20261230audioalerte1"></script>
</body>
</html>`;
}

async function joursDisponibles(db) {
  const arch = await lireContenu(db, 'cpc_archive');
  const s = new Set(((arch && arch.courses) || []).filter((c) => Array.isArray(c.a) && c.a.length).map((c) => iso(c.d)));
  return { arch, jours: [...s].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort().reverse() };
}

function rendreJour(L, D) {
  const par = {};
  L.forEach((c) => { (par[c.h] = par[c.h] || []).push(c); });
  const hippos = Object.keys(par);
  let h = '', i = 0;
  for (const hp of hippos) {
    const cs = par[hp].sort((a, b) => num(a.c) - num(b.c));
    const det0 = D[hp + '|' + num(cs[0].c)];
    const fams = [...new Set(cs.map((c) => { const d = D[c.h + '|' + num(c.c)]; return d ? (estTrot(d) ? 'trot' : 'galop') : (/trot/i.test(c.di || '') ? 'trot' : c.di ? 'galop' : ''); }).filter(Boolean))];
    h += `<section class="card reu"><h2>${esc(hp)}</h2><p class="hp">${det0 && det0.hippo ? esc(titre(det0.hippo)) + ' · ' : ''}${cs.length} course${cs.length > 1 ? 's' : ''}${fams.length ? ' · ' + fams.join(' et ') : ''}</p>`;
    for (const c of cs) h += blocCourse(c, D[c.h + '|' + num(c.c)], i++);
    h += '</section>';
  }
  return { h, hippos };
}

export async function onRequestGet({ request, env, params }) {
  const html = (s, code = 200) => new Response(s, { status: code, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
  if (!env.DB) return html(page('Arrivées et rapports – N-TURF', '', '/arrivees', '<p class="empty">Indisponible pour le moment.</p>'), 503);
  await initDb(env.DB);
  const { arch, jours } = await joursDisponibles(env.DB);
  const p = Array.isArray(params.jour) ? params.jour : (params.jour ? [params.jour] : []);
  const fil = (x) => `<p class="filariane"><a href="/">Accueil N-TURF</a> › ${x ? `<a href="/arrivees">Arrivées et rapports</a> › ${esc(x)}` : 'Arrivées et rapports'}</p>`;

  if (!p.length) {
    const parAnnee = {};
    jours.forEach((j) => { const a = j.slice(0, 4), k = j.slice(0, 7); ((parAnnee[a] = parAnnee[a] || {})[k] = parAnnee[a][k] || []).push(j); });
    const listes = Object.keys(parAnnee).sort().reverse().map((a, ia) => {
      const mois = Object.keys(parAnnee[a]).sort().reverse();
      const nb = mois.reduce((n, k) => n + parAnnee[a][k].length, 0);
      const blocs = mois.map((k, im) => { const m = Number(k.slice(5, 7)); return `<details class="moisd"${ia === 0 && im === 0 ? ' open' : ''}><summary>${MOIS[m - 1].charAt(0).toUpperCase() + MOIS[m - 1].slice(1)} <small>${parAnnee[a][k].length} jour${parAnnee[a][k].length > 1 ? 's' : ''}</small></summary><div class="jours">${parAnnee[a][k].map((j) => `<a href="/arrivees/${j}">${frLong(j).replace(/^./, (x) => x.toUpperCase())}</a>`).join('')}</div></details>`; }).join('');
      return `<details class="annee"${ia === 0 ? ' open' : ''}><summary>${a} <small>${nb} jour${nb > 1 ? 's' : ''}</small></summary>${blocs}</details>`;
    }).join('');
    const corps = `${fil('')}<h1>Arrivées et rapports PMU, jour par jour</h1>
<p class="lead">Choisis une année, puis un mois, puis une date : arrivée officielle, chevaux, drivers et jockeys, entraîneurs et rapports PMU de chaque course suivie par N-TURF.</p>
${jours.length ? listes : '<section class="card"><p class="empty">Les premières archives arrivent bientôt.</p></section>'}`;
    return html(page('Arrivées et rapports PMU, jour par jour – N-TURF', 'Comptes rendus des courses suivies par N-TURF (trot et galop) : arrivées officielles, chevaux, drivers, jockeys, entraîneurs, rapports PMU et bilan de la synthèse N-TURF, jour par jour.', '/arrivees', corps));
  }

  const jour = p[0];
  if (p.length > 1 || !/^\d{4}-\d{2}-\d{2}$/.test(jour)) return html(page('Page introuvable – N-TURF', '', '/arrivees', '<h1>Page introuvable</h1><p><a href="/arrivees">Voir toutes les arrivées</a></p>'), 404);
  const L = ((arch && arch.courses) || []).filter((c) => iso(c.d) === jour && Array.isArray(c.a) && c.a.length);
  if (!L.length) return html(page('Arrivées et rapports – N-TURF', '', '/arrivees', `<h1>Pas d'arrivées pour le ${esc(frLong(jour))}</h1><p><a href="/arrivees">Voir toutes les arrivées</a></p>`), 404);
  let D = {};
  try { D = await detailsJour(env.DB, jour, L); } catch (e) { D = {}; } // sans le PMU, la page garde les arrivées et rapports
  const { h, hippos } = rendreJour(L, D);
  const i = jours.indexOf(jour), prec = jours[i + 1], suiv = jours[i - 1];
  const nav = `<p class="jourbar">${prec ? `<a class="btn ghost" href="/arrivees/${prec}">◀ Jour précédent</a>` : ''} <a class="btn ghost" href="/arrivees">Tous les jours</a> ${suiv ? `<a class="btn ghost" href="/arrivees/${suiv}">Jour suivant ▶</a>` : ''}</p>`;
  const lieux = hippos.join(', ');
  const jl = frLong(jour);
  const corps = `${fil(jl)}<h1>Arrivées et rapports du ${esc(jl)}</h1>
<p class="lead">${esc(lieux)} : le compte rendu de chaque course, les arrivées officielles et les rapports PMU.</p>
<div class="bilan"><b>Le bilan de la journée.</b> ${esc(bilanJour(L, D))}</div>
${nav}${h}
<p class="note">Arrivées et rapports officiels du PMU. Les numéros encadrés en bleu foncé sont les chevaux de la synthèse N-TURF présents à l'arrivée ; le trait bleu foncé signale, dans l'arrivée, un cheval cité parmi ses 3 premiers.</p>
${nav}`;
  const ld = { '@context': 'https://schema.org', '@type': 'Article', headline: `Arrivées et rapports PMU du ${jl}`, datePublished: jour, inLanguage: 'fr', author: { '@type': 'Organization', name: 'N-TURF' }, publisher: { '@type': 'Organization', name: 'N-TURF', logo: { '@type': 'ImageObject', url: 'https://n-turf.net/icone-nturf-512.png' } }, mainEntityOfPage: 'https://n-turf.net/arrivees/' + jour };
  return html(page(`Arrivées et rapports PMU du ${jl} – ${lieux} – N-TURF`, `Compte rendu des courses du ${jl} (${lieux}) : arrivées, chevaux, drivers et jockeys, entraîneurs, rapports PMU et bilan de la synthèse N-TURF.`, '/arrivees/' + jour, corps, ld));
}
