// GAZETTE DU TURF N-TURF (27/12/2026, Bruno) : UN seul journal, trois visions,
// en pages DENSES façon journal papier : bandeau de réunion, chaque course en
// tableau des partants + encadré « La conclusion N-TURF » à droite, tout lisible
// sans descendre des écrans. Nos données, nos couleurs, nos textes uniquement :
// programme et partants du site, 3 premiers de la synthèse (ce qui est public),
// favoris du matin. Aucune méthode, aucune source, aucune promesse.
import { initDb, lireContenu, currentUser } from './_auth.js';
import { prepJournal, billetsPublies, lienBillet } from './_journal.js';
import { assurerRecapJournal } from './_recap_journal.js';
import { prog } from './_jeu.js';
import { detailReunion, memeHippo } from './_pmu.js';
import { jourParis } from './_acces.js';
import { slug } from './_annuaire.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const dateLongue = () => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  return `${JOURS[d.getDay()]} ${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()}`;
};
const heure = (ms) => ms ? new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(ms)).replace(':', 'h') : '';
const coteFr = (x) => x > 0 ? String(Math.round(x * 10) / 10).replace('.', ',') : '—';
const titreUne = (b) => {
  const m = String((b && b.texte) || '').match(/<h2>([\s\S]*?)<\/h2>/);
  return m ? m[1].replace(/<[^>]+>/g, '') : (b ? b.titre.replace(/^[^—]+—\s*/, '') : '');
};

const VISIONS = [
  { type: 'recap', classe: '', nom: '🏇 Le Journal des Courses', accroche: 'Favoris du matin, Quinté+, ticket et cheval du jour. Hier, l’arrivée a parlé.', page: 2 },
  { type: 'recap-pro', classe: 'pro', nom: '🐴 Le Journal des Pros', accroche: 'Entraîneurs, drivers, jockeys, éleveurs et chevaux en vue, hier et aujourd’hui.', page: 3 },
  { type: 'recap-manager', classe: 'manager', nom: '🐎 Le Journal des Écuries', accroche: 'Montes des joueurs, cœurs des joueurs, trésoreries et vie de Racing Life.', page: 4 },
];

// ── Page Courses dense : réunion par réunion, course par course ──
async function pageCourses(db, membre) {
  const auj = jourParis();
  const dp = auj.slice(8, 10) + auj.slice(5, 7) + auj.slice(0, 4);
  const [p, cpc, fanny] = await Promise.all([
    prog(db, auj).catch(() => null),
    lireContenu(db, 'cpc-' + auj).catch(() => null),
    lireContenu(db, 'fanny-' + auj).catch(() => null).then((f) => f || lireContenu(db, 'fanny').catch(() => null)),
  ]);
  // ⚡ Cheval repéré N-TURF (27/12/2026, Bruno) : repérés publiés du jour
  // (notes du course par course + repérés de Fanny), rien d'autre.
  const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : d || '');
  const reperesFanny = new Map();
  if (fanny && isoDe(fanny.date) === auj) for (const l of fanny.lignes || [])
    reperesFanny.set(l.r + '|' + l.c, new Set((l.ch || []).map(Number).filter((n) => n > 0)));
  const reunions = ((p && p.programme && p.programme.reunions) || [])
    .filter((r) => r.pays && r.pays.code === 'FRA').slice(0, 3);
  if (!reunions.length) return { tout: '', une: '' };
  const courseCpc = (hippo, num) => {
    for (const re of (cpc && cpc.reunions) || []) {
      if (!memeHippo(re.hippodrome || re.brut, hippo)) continue;
      const c = (re.courses || []).find((x) => parseInt(String(x.course || '').replace(/\D/g, ''), 10) === num);
      if (c) return c;
    }
    return null;
  };
  const syntheseDe = (hippo, num) => {
    const c = courseCpc(hippo, num);
    return c ? (c.synthese || []).map(Number).filter((n) => n > 0).slice(0, 3) : [];
  };
  const reperesDe = (hippo, num, rNum) => {
    const c = courseCpc(hippo, num);
    const set = new Set(c ? (c.notes || []).map(Number).filter((n) => n > 0) : []);
    for (const n of reperesFanny.get(rNum + '|' + num) || []) set.add(n);
    return set;
  };
  const detailsParReunion = new Map();
  for (const re of reunions) {
    try { detailsParReunion.set(re.numOfficiel, await detailReunion(db, dp, re)); }
    catch (e) { detailsParReunion.set(re.numOfficiel, []); }
  }
  // Forme de l'entraîneur (27/12/2026, Bruno) : pastille CSS bien visible
  // verte / orange / rouge (l'émoticône se lisait blanche), d'après ses
  // résultats des 90 derniers jours ; à défaut de recul, historique 2024-2025.
  const formeEntr = new Map();
  try {
    const ids = [...new Set([...detailsParReunion.values()].flatMap((ds) => ds.flatMap((d) => (d.partants || []).map((x) => x.entr ? slug('entraineur', x.entr) : null))).filter(Boolean))];
    if (ids.length) {
      const depuis = new Date(Date.parse(auj + 'T12:00:00Z') - 90 * 86400000).toISOString().slice(0, 10);
      const rows = [];
      for (let i = 0; i < ids.length; i += 80) { const lot = ids.slice(i, i + 80);
        rows.push(...((await db.prepare(`SELECT entr, COUNT(*) partants, SUM(CASE WHEN place=1 THEN 1 ELSE 0 END) victoires, SUM(CASE WHEN place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) places FROM an_partants WHERE entr IN (${lot.map(() => '?').join(',')}) AND jour >= ? AND jour < ? AND place IS NOT NULL GROUP BY entr`).bind(...lot, depuis, auj).all()).results || [])); }
      for (const r of rows) formeEntr.set(r.entr, { ...r, periode: 'ces 90 derniers jours' });
      const manquants = ids.filter((id) => !formeEntr.has(id) || formeEntr.get(id).partants < 5);
      if (manquants.length) {
        const agg = [];
        for (let i = 0; i < manquants.length; i += 80) { const lot = manquants.slice(i, i + 80);
          agg.push(...((await db.prepare(`SELECT pro_id entr, SUM(partants) partants, SUM(victoires) victoires, SUM(places) places FROM an_agregats WHERE pro_id IN (${lot.map(() => '?').join(',')}) AND annee >= 2024 GROUP BY pro_id`).bind(...lot).all()).results || [])); }
        for (const r of agg) if (r.partants >= 5) formeEntr.set(r.entr, { ...r, periode: 'en 2024-2025' });
      }
    }
  } catch (e) { /* forme indisponible : pastille grise, rien d'inventé */ }
  const pastille = (cls) => `<span class="gz-pastille ${cls}" style="display:inline-block;width:13px;height:13px;border-radius:50%;background:${{ 'gz-verte': '#1E9E4A', 'gz-orange': '#F28C13', 'gz-rouge': '#D92626', 'gz-grise': '#9AA7B8' }[cls] || '#9AA7B8'};border:1.5px solid #0D1E3D;vertical-align:-2px;margin-right:2px"></span>`;
  const formeDe = (nom) => {
    if (!nom) return '';
    const r = formeEntr.get(slug('entraineur', nom));
    if (!r || r.partants < 3) return `<span class="gz-forme" title="Forme entraîneur : pas assez de recul">${pastille('gz-grise')}🐎</span> `;
    const taux = r.places / r.partants;
    const [cls, mot] = taux >= 0.35 ? ['gz-verte', 'en forme'] : taux >= 0.2 ? ['gz-orange', 'forme moyenne'] : ['gz-rouge', 'froid'];
    return `<span class="gz-forme" title="Entraîneur ${mot} : ${r.victoires} victoire${r.victoires > 1 ? 's' : ''}, ${r.places} dans les 3, ${r.partants} partants ${r.periode}">${pastille(cls)}🐎</span> `;
  };
  // Petit compartiment hippodrome / photographe (27/12/2026, Bruno) : leur place
  // dans le journal, en petit — annonce validée de l'hippodrome du jour, photos
  // validées (crédit toujours, cheval nommé), et ce qui se dit sur les partants
  // (analyses du jour). Rien d'inventé : sans donnée, une invitation à prendre la place.
  const coinHippo = async () => {
    const hipposJour = reunions.map((re) => (re.hippodrome && (re.hippodrome.libelleCourt || re.hippodrome.libelleLong)) || ('R' + re.numOfficiel));
    const nomsPartants = new Set([...detailsParReunion.values()].flatMap((ds) => ds.flatMap((d) => (d.partants || []).map((x) => String(x.nom || '').toUpperCase()))));
    const court = (s, n) => { const t = String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
    const lignes = [];
    try {
      const r = await db.prepare("SELECT data FROM acteurs_fiches WHERE type = 'hippodrome' AND visible = 1 AND masque = 0 LIMIT 60").all();
      for (const f of r.results || []) {
        let d = {}; try { d = JSON.parse(f.data); } catch (e) { continue; }
        if (!hipposJour.some((h) => memeHippo(d.nom || d.hippo, h))) continue;
        const j = (Array.isArray(d.journees) ? d.journees : []).filter((x) => x && x.date >= auj && x.titre).sort((a, b) => a.date < b.date ? -1 : 1)[0];
        const mot = court(d.annonces || d.mot || '', 200);
        lignes.push(`<li>🏟 <b>${esc(d.nom || '')}</b>${j ? ' — ' + esc(j.titre) + (j.date === auj ? ' <b>aujourd’hui</b>' : ' le ' + j.date.split('-').reverse().join('/')) : ''}${mot ? ' · ' + esc(mot) : ''} <a href="/acteurs.html">Sa fiche →</a></li>`);
      }
    } catch (e) { /* pas encore de fiche hippodrome validée */ }
    const photos = [];
    try {
      const r = await db.prepare(`SELECT p.id, p.cheval, f.data FROM acteurs_photos p JOIN acteurs_fiches f ON f.id = p.fiche_id
        WHERE p.cheval IS NOT NULL AND p.ordre < 850 AND f.visible = 1 AND f.masque = 0 ORDER BY p.id DESC LIMIT 30`).all();
      for (const p of r.results || []) { let d = {}; try { d = JSON.parse(p.data); } catch (e) { /* */ }
        if (d.nom) photos.push({ src: '/api/acteurs/photo?id=' + p.id, cheval: p.cheval, auteur: d.nom, texte: '' }); }
    } catch (e) { /* */ }
    try {
      const r = await db.prepare("SELECT id, auteur, cheval, texte FROM photos_chevaux_membres WHERE statut = 'validee' ORDER BY id DESC LIMIT 30").all();
      for (const p of r.results || []) photos.push({ src: '/api/acteurs/photos-cheval?photo=' + p.id, cheval: p.cheval, auteur: p.auteur, texte: p.texte || '' });
    } catch (e) { /* */ }
    photos.sort((a, b) => (nomsPartants.has(String(b.cheval).toUpperCase()) ? 1 : 0) - (nomsPartants.has(String(a.cheval).toUpperCase()) ? 1 : 0));
    const vignettes = photos.slice(0, 4).map((p) => `<figure class="gz-coin-photo"><img src="${esc(p.src)}" alt="${esc(p.cheval)}" loading="lazy"><figcaption><b>${esc(p.cheval)}</b>${nomsPartants.has(String(p.cheval).toUpperCase()) ? ' · partant du jour' : ''}<br>📸 ${esc(p.auteur)}${p.texte ? '<br>' + esc(court(p.texte, 90)) : ''}</figcaption></figure>`).join('');
    const analyses = [];
    try {
      const r = await db.prepare('SELECT auteur, hippo, course, texte FROM analyses WHERE jour = ? ORDER BY hippo, CAST(course AS INTEGER), id LIMIT 8').bind(auj).all();
      for (const a of r.results || []) analyses.push(`<li>✍️ <b>${esc(a.auteur)}</b> — ${esc(a.hippo)} C${esc(a.course)} : ${esc(court(a.texte, 220))} <a href="/analyses.html">Lire →</a></li>`);
    } catch (e) { /* pas d'analyse du jour */ }
    return `<aside class="gz-coin">
      <h3>📸 Le coin de l’hippodrome et du photographe</h3>
      <p class="gz-coin-note">Leur petit compartiment dans la Gazette : l’annonce de l’hippodrome, la photo du cheval avec le nom de son auteur, et ce qui se dit sur les partants.</p>
      ${lignes.length ? `<ul>${lignes.join('')}</ul>` : `<p>🏟 <b>${esc(hipposJour.join(' · '))}</b> : directeur d’hippodrome, votre journée spéciale a sa place ici, avec votre photo. <a href="/acteurs.html">Prendre ma place →</a></p>`}
      ${vignettes ? `<div class="gz-coin-photos">${vignettes}</div>` : '<p>📸 Photographe pro ou passionné : postez votre photo avec le nom du cheval, elle paraît ici et sur sa fiche, crédit toujours à votre nom. <a href="/acteurs.html">Poster ma photo →</a></p>'}
      ${analyses.length ? `<p class="gz-conc-titre">Ce qui se dit sur les partants</p><ul>${analyses.join('')}</ul>` : ''}
    </aside>`;
  };
  // Compartiment Analyse Quinté · Hippodrome (27/12/2026, Bruno) : ce qu'il dit
  // sur chaque partant, en petit dans la Gazette. Réservé aux membres comme sa
  // page : le visiteur ne voit que l'invitation, aucun texte.
  const compartimentHippo = async () => {
    const tete = '<h3>✍️ Analyse Quinté · Hippodrome</h3>';
    if (!membre) return `<aside class="gz-hippo">${tete}<p>🔒 Son analyse du Quinté+, partant par partant, est réservée aux membres. <a href="/inscription.html">S’inscrire gratuitement →</a></p></aside>`;
    const h = await lireContenu(db, 'hippo_quinte').catch(() => null);
    const demain = new Date(Date.parse(auj + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
    const hier = new Date(Date.parse(auj + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
    const isoDe2 = (d) => /^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '';
    let iso = h ? isoDe2(h.date) : '';
    // Ses textes vivent aussi, et souvent seulement, dans ses fiches chevaux
    // (fc_fiches, qui='td:hippodrome') : la Gazette les affiche directement,
    // jamais un simple lien vers sa page (27/12/2026, Bruno).
    const fichesPour = async (jour, r, c) => {
      try {
        const q = r && c
          ? db.prepare("SELECT n, nom, statut, com, pour, contre FROM fc_fiches WHERE qui = 'td:hippodrome' AND jour = ? AND r = ? AND c = ? ORDER BY n").bind(jour, r, c)
          : db.prepare("SELECT n, nom, statut, com, pour, contre FROM fc_fiches WHERE qui = 'td:hippodrome' AND jour = ? ORDER BY r, c, n").bind(jour);
        return (await q.all()).results || [];
      } catch (e) { return []; }
    };
    let c = (h && h.course) || {};
    let fiches = iso && iso <= demain ? await fichesPour(iso, c.r, c.c) : [];
    if (!fiches.length && !(h && (h.chevaux || []).some((x) => x && x.texte))) {
      for (const jour of [auj, demain, hier]) {
        fiches = await fichesPour(jour, null, null);
        if (fiches.length) { iso = jour; break; }
      }
    }
    const propre = (t) => String(t || '').replace(/[\u200b\u200c\u200d\ufeff]/g, '').trim();
    const texteCheval = (t) => propre(t).replace(/^\d{1,2}\s*[—–\-.)]\s*[^:(]{1,40}(\([^)]*\))?\s*:\s*/, '');
    const texteFiche = (t) => propre(String(t || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n'));
    // Gazette (27/12/2026, Bruno) : seulement son AVIS. Les longs textes du
    // haut, le scénario et les listes Pour/Contre lassent le lecteur : on ne
    // garde que le verdict de chaque partant, et sa phrase d'accroche.
    const sansEmoji = (t) => propre(t).replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '').replace(/\s+/g, ' ').trim();
    const avisDe = (texte) => {
      const lignes = String(texte || '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
      let verdict = '', accroche = '';
      for (const l of lignes) {
        const v = l.match(/verdict\s*:\s*(.+)$/i);
        if (v && !verdict) verdict = sansEmoji(v[1]);
        const p = l.match(/punchline\s*:\s*(.+)$/i);
        if (p && !accroche) accroche = sansEmoji(p[1]).replace(/^[«"“]\s*/, '').replace(/\s*[»"”]$/, '');
      }
      return { verdict, accroche };
    };
    const parN = new Map();
    for (const x of (h && h.chevaux) || []) if (x && x.n) parN.set(Number(x.n), { n: Number(x.n), nom: x.nom || '', np: !!x.np, brut: texteCheval(x.texte) });
    const STATUT = { base: 'Base', chance: 'Chance', outsider: 'Outsider', ecarte: 'Écarté' };
    const AVIS_STATUT = { Base: 'À retenir en priorité.', Chance: 'Une vraie chance.', Outsider: 'Outsider à surveiller.', 'Écarté': 'Écarté.' };
    for (const f of fiches) {
      const ancien = parN.get(Number(f.n)) || { n: Number(f.n), nom: '', brut: '' };
      parN.set(Number(f.n), { ...ancien, nom: f.nom || ancien.nom, statut: STATUT[f.statut] || ancien.statut || '', brut: [texteFiche(f.com), ancien.brut].filter(Boolean).join('\n') });
    }
    const chevaux = [...parN.values()].map((x) => {
      const { verdict, accroche } = avisDe(x.brut);
      const v = (verdict || AVIS_STATUT[x.statut] || '').replace(/^(base|chance|outsider|écarté|coup de cœur)\s*[—–:-]\s*/i, '');
      return { ...x, verdict: v ? v.charAt(0).toUpperCase() + v.slice(1) : '', accroche };
    }).filter((x) => x.verdict || x.accroche).sort((a, b) => a.n - b.n);
    if (!chevaux.length && !(h && (h.prono || []).length))
      return `<aside class="gz-hippo">${tete}<p>Son avis sur le Quinté+ arrive dans la matinée, ici même, partant par partant.</p></aside>`;
    const dateFr = iso ? iso.split('-').reverse().join('/') : '';
    const classeStatut = (s) => s === 'Base' ? 'base' : s === 'Chance' ? 'chance' : s === 'Outsider' ? 'outsider' : s === 'Écarté' ? 'ecarte' : '';
    return `<aside class="gz-hippo">${tete}
      <p class="gz-hippo-course"><b>Quinté+${iso === demain ? ' de demain' : iso && iso < auj ? ' du ' + esc(dateFr) : ''}</b>${c.hippo ? ' · ' + esc(c.hippo) : ''}${c.libelle ? ' · ' + esc(c.libelle) : ''}${c.r && c.c ? ' · R' + c.r + 'C' + c.c : ''}</p>
      ${(h && h.prono || []).length ? `<p class="gz-hippo-prono"><span>Son pronostic</span>${h.prono.map((n) => `<b>${esc(n)}</b>`).join('')}</p>` : ''}
      <p class="gz-conc-titre">Son avis, partant par partant</p>
      <table class="gz-hippo-table"><thead><tr><th>N°</th><th>Cheval</th><th>Son avis</th><th>Verdict</th></tr></thead><tbody>${chevaux.map((x) => `<tr class="${classeStatut(x.statut)}"><td class="gz-hippo-n">${esc(x.n)}</td><td class="gz-hippo-nom">${esc(x.nom || '')}${x.np ? ' <i>non-partant</i>' : ''}</td><td><span class="gz-hippo-statut">${esc(x.statut || '—')}</span></td><td class="gz-hippo-verdict">${esc(x.verdict || '')}</td></tr>`).join('') || '<tr><td colspan="4">Son avis arrive.</td></tr>'}</tbody></table>
      <p class="gz-hippo-sig">— Hippodrome · <a href="/hippodrome.html">son analyse complète →</a></p></aside>`;
  };
  const legende = `<p class="gz-legende">⚡ <b>Cheval repéré N-TURF</b> · casaque portée en course · forme de l’entraîneur : <span class="gz-pastille gz-verte"></span>🐎 en forme · <span class="gz-pastille gz-orange"></span>🐎 moyen · <span class="gz-pastille gz-rouge"></span>🐎 froid · <span class="gz-pastille gz-grise"></span>🐎 pas assez de recul</p>`;
  const coin = await coinHippo().catch(() => '');
  const hippoBloc = await compartimentHippo().catch(() => '');
  const blocs = [legende, hippoBloc, coin];
  for (const re of reunions) {
    const hippo = (re.hippodrome && (re.hippodrome.libelleCourt || re.hippodrome.libelleLong)) || ('R' + re.numOfficiel);
    const details = detailsParReunion.get(re.numOfficiel) || [];
    const discs = [...new Set((re.courses || []).map((c) => c.discipline).filter(Boolean))].join(' · ');
    blocs.push(`<div class="gz-reunion"><span class="gz-reunion-r">R${re.numOfficiel}</span><strong>${esc(hippo)}</strong><span>${esc(discs.toLowerCase())} · ${(re.courses || []).length} courses</span><span class="gz-reunion-note">Nos 3 premiers et le favori du matin, course par course</span></div>`);
    for (const c of re.courses || []) {
      const det = details.find((x) => x.num === c.numOrdre);
      const partants = ((det && det.partants) || []).filter((x) => !x.np);
      const quinte = (c.paris || []).some((x) => x.codePari === 'QUINTE_PLUS');
      const syn = syntheseDe(hippo, c.numOrdre);
      const parCote = [...partants].filter((x) => x.coteRef > 0).sort((a, b) => a.coteRef - b.coteRef);
      const fav = parCote[0];
      const bases = syn.length ? syn : parCote.slice(0, 3).map((x) => x.n);
      const outsiders = parCote.filter((x) => !bases.includes(x.n)).slice(0, 3);
      const nomDe = (n) => { const x = partants.find((y) => y.n === n); return x ? esc(x.nom) : ''; };
      const arrivee = (det && det.arrivee) || [];
      const reperes = reperesDe(hippo, c.numOrdre, re.numOfficiel);
      const lignes = partants.map((x) => `<tr${bases.includes(x.n) ? ' class="gz-base"' : ''}><td class="gz-n">${x.n}</td><td class="gz-cheval">${x.casaque ? `<img class="gz-casaque" src="${esc(x.casaque)}" alt="Casaque" loading="lazy">` : ''}${reperes.has(x.n) ? '<span class="gz-repere" title="Cheval repéré N-TURF">⚡</span> ' : ''}${esc(x.nom)}${x.fer ? ' <span class="gz-fer">' + esc(x.fer) + '</span>' : ''}${x.oeil ? ' <span class="gz-fer">œill.</span>' : ''}</td><td>${x.age || ''}${x.sexe ? ' ' + esc(x.sexe) : ''}</td><td class="gz-monte">${esc(x.monte || '')}</td><td class="gz-entr">${formeDe(x.entr)}${esc(x.entr || '')}</td><td class="gz-mus">${esc(x.musique || '')}</td><td class="gz-cote">${coteFr(x.coteRef)}</td></tr>`).join('');
      blocs.push(`<section class="gz-course">
        <header class="gz-course-tete"><span class="gz-course-num">${c.numOrdre}<small>${heure(c.heureDepart)}</small></span>
        <div><h3>${esc(c.libelle || ('Course ' + c.numOrdre))}${quinte ? ' <span class="gz-quinte">Quinté+</span>' : ''}</h3>
        <p>${esc((c.discipline || '').toLowerCase())}${det && det.distance ? ' · ' + det.distance + ' m' : ''}${det && det.allocation ? ' · ' + Number(det.allocation).toLocaleString('fr-FR') + ' €' : ''} · ${partants.length} partants${arrivee.length ? ' · <b>arrivée ' + arrivee.slice(0, 5).join('-') + '</b>' : ''}</p></div>
        ${fav ? `<div class="gz-fav">Favori du matin<b>${fav.n} ${esc(fav.nom)}</b><span>cote ${coteFr(fav.coteRef)} — tiendra-t-il son rang ?</span></div>` : ''}</header>
        <div class="gz-course-corps">
          <table class="gz-table"><thead><tr><th>N°</th><th>Cheval</th><th>Âge</th><th>Driver / jockey</th><th class="gz-entr">Entraîneur</th><th class="gz-mus">Musique</th><th>Cote matin</th></tr></thead><tbody>${lignes || '<tr><td colspan="7">Partants à venir dans la matinée.</td></tr>'}</tbody></table>
          <aside class="gz-conclusion"><h4>La conclusion<br>N-TURF</h4>
            <p class="gz-conc-titre">Nos 3 premiers</p>
            <ol>${bases.map((n) => `<li><b>${n}</b> ${nomDe(n)}</li>`).join('') || '<li>À venir</li>'}</ol>
            ${outsiders.length ? `<p class="gz-conc-titre">À surveiller</p><ul>${outsiders.map((x) => `<li><b>${x.n}</b> ${esc(x.nom)}</li>`).join('')}</ul>` : ''}
            <p class="gz-conc-note">Sélection figée avant le départ, bilan en toute transparence, aucune promesse.</p>
          </aside>
        </div>
      </section>`);
    }
  }
  const tout = blocs.join('\n');
  return { tout, une: [blocs[0], blocs[1], blocs[2], ...blocs.slice(3, 4 + ((reunions[0].courses || []).length))].join('\n') };
}

const CSS = `
.gz-barre{position:sticky;bottom:10px;z-index:50;display:flex;gap:8px;justify-content:center;align-items:center;flex-wrap:wrap;margin:14px auto 6px;max-width:1240px}
.gz-barre button{border:2px solid #0D1E3D;background:#0D1E3D;color:#fff;font-weight:900;font-size:16px;padding:12px 18px;cursor:pointer;min-height:52px;opacity:1!important;pointer-events:auto;box-shadow:0 4px 14px rgba(13,30,61,.35)}
.gz-barre button[disabled]{opacity:1!important;background:#5A6B84;border-color:#5A6B84;color:#fff;cursor:default}
.gz-barre .gz-num{background:#fff!important;color:#0D1E3D;cursor:default;opacity:1!important}
.gz-barre .gz-print{background:#A87C06;border-color:#A87C06}
.gz-onglets{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin:10px 0}
.gz-onglets button{font-weight:900;padding:10px 14px;border:2px solid #0D1E3D;background:#fff;color:#0D1E3D;cursor:pointer;font-size:15px;min-height:48px}
.gz-onglets button.on{background:#0D1E3D;color:#fff}
.gz-onglets button.on.pronos{background:#A87C06;border-color:#A87C06}
.gz-onglets button.on.pro{background:#1A2F58;border-color:#1A2F58}
.gz-onglets button.on.manager{background:#1E4D2E;border-color:#1E4D2E}
.gz-page{display:none}
.gz-page.on{display:block;animation:gzTourne .35s ease}
@keyframes gzTourne{from{opacity:0;transform:translateX(26px)}to{opacity:1;transform:none}}
.gazette-page{max-width:1240px}
.gz-feuille{background:#fffdf6;border:1px solid #D8C58A;box-shadow:0 14px 34px rgba(13,30,61,.16);padding:12px 14px 16px;margin:0 auto;max-width:1240px;color:#0D1E3D}
.gz-pied{display:flex;justify-content:space-between;border-top:3px double #0D1E3D;margin-top:12px;padding-top:6px;font-family:Georgia,serif;font-style:italic;color:#33496E;font-size:13px}
/* Bandeau journal */
.gz-bandeau{background:linear-gradient(90deg,#0D1E3D 55%,#A87C06);color:#fff;display:flex;align-items:center;gap:18px;padding:10px 16px;flex-wrap:wrap}
.gz-bandeau h1{font-family:'Playfair Display',Georgia,serif;font-size:clamp(30px,4.6vw,46px);line-height:1;margin:0;color:#fff}
.gz-bandeau .gz-bandeau-date{font-weight:800;text-transform:uppercase;letter-spacing:.05em;font-size:13px}
.gz-bandeau .gz-bandeau-devise{font-family:Georgia,serif;font-style:italic;font-size:16px;margin-left:auto;text-align:right}
.gz-sommaire-bande{display:flex;gap:0;background:#F0B429;color:#0D1E3D;font-weight:900;font-size:14px;flex-wrap:wrap}
.gz-sommaire-bande span{padding:6px 14px;border-right:1px solid rgba(13,30,61,.3)}
/* Une dense */
.gz-front{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:10px 0}
.gz-front .gazette-card{padding:12px 14px;box-shadow:none}
.gz-front .gazette-card h2{font-size:24px;margin:5px 0}
.gz-front .gazette-card p{font-size:14px;line-height:1.4;margin:4px 0}
/* Réunion et courses, façon page de journal */
.gz-reunion{display:flex;align-items:center;gap:14px;background:#1E5BB5;color:#fff;padding:7px 14px;margin:14px 0 8px;flex-wrap:wrap}
.gz-reunion-r{background:#fff;color:#1E5BB5;font-weight:900;font-size:20px;padding:2px 12px;border-radius:3px}
.gz-reunion strong{font-family:'Playfair Display',Georgia,serif;font-size:26px}
.gz-reunion span{font-weight:700}
.gz-reunion-note{margin-left:auto;font-size:13px;font-style:italic}
.gz-course{border:1.5px solid #0D1E3D;margin:0 0 10px;background:#fff}
.gz-course-tete{display:flex;align-items:stretch;gap:12px;border-bottom:1.5px solid #0D1E3D;background:#FFF8E8}
.gz-course-num{background:#0D1E3D;color:#F0B429;font-weight:900;font-size:30px;line-height:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:6px 14px;min-width:74px}
.gz-course-num small{color:#fff;font-size:14px;margin-top:3px}
.gz-course-tete h3{font-family:'Playfair Display',Georgia,serif;font-size:23px;margin:6px 0 2px;color:#0D1E3D}
.gz-course-tete p{margin:0 0 7px;font-size:13.5px;color:#33496E;font-weight:700}
.gz-quinte{background:#C8102E;color:#fff;font-family:Arial,sans-serif;font-size:14px;font-weight:900;padding:2px 10px;border-radius:3px;vertical-align:middle}
.gz-fav{margin-left:auto;text-align:right;padding:7px 14px 7px 0;font-size:13px;color:#33496E;max-width:300px}
.gz-fav b{display:block;font-size:17px;color:#0D1E3D}
.gz-course-corps{display:grid;grid-template-columns:minmax(0,1fr) 190px}
.gz-table{width:100%;border-collapse:collapse;font-size:12.5px;line-height:1.25}
.gz-table th{background:#0D1E3D;color:#fff;text-align:left;padding:4px 7px;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em}
.gz-table td{padding:3px 7px;border-bottom:1px solid #E4E8F0;vertical-align:top}
.gz-table tr:nth-child(even) td{background:#F6F8FC}
.gz-table tr.gz-base td{background:#FFF3D6}
.gz-n{font-weight:900;font-size:14px;text-align:center}
.gz-cheval{font-weight:800;text-transform:uppercase}
.gz-fer{color:#A87C06;font-weight:800;font-size:11px}
.gz-casaque{height:24px;width:auto;vertical-align:middle;margin-right:5px}
.gz-repere{color:#A87C06;font-size:15px}
.gz-forme{white-space:nowrap;font-size:12px}.gz-pastille{display:inline-block;width:13px;height:13px;border-radius:50%;border:1.5px solid #0D1E3D;vertical-align:-2px;margin-right:2px}.gz-verte{background:#1E9E4A}.gz-orange{background:#F28C13}.gz-rouge{background:#D92626}.gz-grise{background:#9AA7B8}
.gz-legende{font-size:13px;font-weight:700;color:#33496E;margin:8px 0 0}
.gz-coin{border:2px solid #1A2F58;background:#EEF3FB;padding:10px 14px;margin:10px 0 4px;font-size:13.5px;line-height:1.42}
.gz-coin h3{margin:0 0 4px;font-family:'Playfair Display',Georgia,serif;font-size:21px;color:#1A2F58}
.gz-coin-note{font-style:italic;color:#33496E;margin:0 0 7px}
.gz-coin p{margin:6px 0}.gz-coin ul{margin:5px 0;padding-left:19px}.gz-coin li{margin:3px 0}
.gz-coin-photos{display:flex;gap:10px;flex-wrap:wrap;margin:8px 0 2px}
.gz-coin-photo{margin:0;width:150px}
.gz-coin-photo img{width:150px;height:100px;object-fit:cover;border:1.5px solid #1A2F58;display:block}
.gz-coin-photo figcaption{font-size:11.5px;line-height:1.3;margin-top:3px;color:#33496E}
.gz-hippo{border:2px solid #A87C06;background:#FFF8E8;padding:10px 14px;margin:10px 0 4px;font-size:13.5px;line-height:1.42}
.gz-hippo h3{margin:0 0 4px;font-family:'Playfair Display',Georgia,serif;font-size:23px;color:#7A5C12}
.gz-hippo p{margin:6px 0}.gz-hippo-course{font-weight:700}
.gz-hippo-prono{display:flex;gap:5px;align-items:center;flex-wrap:wrap}.gz-hippo-prono span{font-weight:900;text-transform:uppercase;font-size:12px;letter-spacing:.06em;color:#A87C06;margin-right:4px}
.gz-hippo-prono b{min-width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;background:#fff;border:1.5px solid #1E5BB5;color:#1E5BB5;font-size:19px;border-radius:7px}
.gz-hippo-table{width:100%;border-collapse:collapse;background:#fff;font-size:13.5px}
.gz-hippo-table th{background:#0D1E3D;color:#fff;text-align:left;padding:6px 9px;font-size:11.5px;text-transform:uppercase;letter-spacing:.05em}
.gz-hippo-table td{padding:6px 9px;border-bottom:1px solid #EDE3C4;vertical-align:middle}
.gz-hippo-table tr:nth-child(even) td{background:#FFFDF4}
.gz-hippo-table tr.base td:first-child{box-shadow:inset 5px 0 #1E9E4A}.gz-hippo-table tr.chance td:first-child{box-shadow:inset 5px 0 #1E5BB5}.gz-hippo-table tr.outsider td:first-child{box-shadow:inset 5px 0 #F28C13}.gz-hippo-table tr.ecarte{opacity:.75}.gz-hippo-table tr.ecarte td:first-child{box-shadow:inset 5px 0 #9AA7B8}
.gz-hippo-n{font-weight:900;font-size:17px;color:#A87C06;text-align:center;width:44px}
.gz-hippo-nom{font-weight:800;text-transform:uppercase;white-space:nowrap}
.gz-hippo-statut{font-weight:900;text-transform:uppercase;font-size:11.5px;letter-spacing:.05em;color:#1E5BB5;white-space:nowrap}
.gz-hippo-table tr.base .gz-hippo-statut{color:#177A3A}.gz-hippo-table tr.outsider .gz-hippo-statut{color:#C26A00}.gz-hippo-table tr.ecarte .gz-hippo-statut{color:#5A6B84}
.gz-hippo-verdict{font-weight:600;color:#0D1E3D}
@media(max-width:820px){.gz-hippo-nom{white-space:normal}.gz-hippo-table{font-size:12.5px}.gz-hippo-table td,.gz-hippo-table th{padding:5px 6px}}
.gz-mus{font-family:ui-monospace,monospace;font-size:11.5px;white-space:nowrap}
.gz-cote{font-weight:900;text-align:right}
.gz-conclusion{background:#EEF3FB;border-left:1.5px solid #0D1E3D;padding:9px 12px;font-size:13.5px}
.gz-conclusion h4{margin:0 0 7px;background:#1E5BB5;color:#fff;text-align:center;font-size:16px;line-height:1.2;padding:6px 4px;border-radius:3px}
.gz-conc-titre{font-weight:900;text-transform:uppercase;font-size:12px;letter-spacing:.06em;color:#A87C06;margin:8px 0 3px}
.gz-conclusion ol,.gz-conclusion ul{margin:0;padding-left:20px;line-height:1.45}
.gz-conc-note{font-size:11.5px;font-style:italic;color:#33496E;margin:9px 0 0}
/* Journaux Pros et Écuries : même densité */
.gz-dense .gazette-une{grid-template-columns:minmax(0,1.7fr) minmax(200px,.7fr);gap:14px;padding:14px;box-shadow:none}
.gz-dense .gazette-une h2{font-size:clamp(26px,3.6vw,40px);margin:4px 0 7px}
.gz-dense .gazette-chapo{font-size:16.5px;line-height:1.4}
.gz-dense .gazette-photo img{min-height:150px;max-height:210px}
.gz-dense .gazette-sommaire{margin:9px 0}
.gz-dense .gazette-sommaire a{padding:8px 12px;font-size:14px}
.gz-dense .gazette-cols{gap:10px}
.gz-dense .gazette-rubrique{padding:12px 14px;box-shadow:none;font-size:13.5px}
.gz-dense .gazette-rubrique>h3{font-size:22px;margin-bottom:7px}
.gz-dense .gazette-rubrique p{line-height:1.42;margin:6px 0}
.gz-dense .gazette-rubrique ul{line-height:1.4;margin:5px 0}
.gz-dense .gazette-rubrique li{margin:3px 0}
.gz-dense .gazette-encadre{padding:11px 14px;margin:10px 0;font-size:13.5px}
.gz-dense .gazette-encadre h3,.gz-dense .gazette-encadre h4{font-size:20px;margin-bottom:5px}
.gz-dense .gazette-chiffres div{padding:8px 4px}
.gz-dense .gazette-chiffres b{font-size:28px}
@media(max-width:820px){
  .gz-front{grid-template-columns:1fr}
  .gz-course-corps{grid-template-columns:minmax(0,1fr) 132px}
  .gz-table .gz-entr,.gz-table .gz-mus{display:none}
  .gz-table{font-size:11.5px}.gz-table td,.gz-table th{padding:3px 4px}
  .gz-fav{display:none}
  .gz-course-tete h3{font-size:18px}
  .gz-reunion-note{display:none}
  .gz-dense .gazette-une{grid-template-columns:1fr}
  .gz-bandeau .gz-bandeau-devise{margin-left:0;text-align:left}
}
@media print{
  header,nav,footer,.gz-barre,.gz-onglets,#chatflot,.chatflot,.banniere-partenaire{display:none!important}
  body{background:#fff!important}
  main{padding:0!important;margin:0!important;max-width:none!important}
  .gz-page{display:block!important;page-break-after:always;break-after:page}
  .gz-page:last-of-type{page-break-after:auto;break-after:auto}
  .gz-feuille{box-shadow:none;border:0;max-width:none;padding:0}
  .gz-course{break-inside:avoid}
  a{color:#0D1E3D!important;text-decoration:none!important}
  @page{margin:10mm}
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

export async function onRequestGet({ request, env }) {
  const html = (s, code = 200) => new Response(String(s).replaceAll('Turf Manager', 'Racing Life').replaceAll('TURF MANAGER', 'RACING LIFE'), { status: code, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, no-cache, must-revalidate' } });
  let billets = [], courses = '', coursesUne = '';
  if (env.DB) {
    try {
      await initDb(env.DB); await prepJournal(env.DB);
      await assurerRecapJournal(env.DB);
      billets = await billetsPublies(env.DB);
      const u = await currentUser(env.DB, request).catch(() => null);
      const pc = await pageCourses(env.DB, !!u).catch(() => null); courses = (pc && pc.tout) || ''; coursesUne = (pc && pc.une) || '';
    } catch (e) { billets = []; }
  }
  const parType = {};
  for (const v of VISIONS) parType[v.type] = billets.find((b) => b.type === v.type) || null;
  const date = dateLongue();
  const bandeau = (titre, page) => `<div class="gz-bandeau"><div><div class="gz-bandeau-date">N-TURF · ${esc(date)} · Gratuit</div><h1>${titre}</h1></div><div class="gz-bandeau-devise">Un seul journal, trois visions :<br>la passion du cheval, avant tout.${page ? '<br>Page ' + page + ' / 6' : ''}</div></div>
    <div class="gz-sommaire-bande"><span>🏇 Courses · page 2</span><span>🐴 Pros · page 3</span><span>🐎 Écuries · page 4</span><span>📒 Bilan N-TURF · page 5</span><span>📝 Notes d’hier · page 6</span><span>🖨 Imprimable à la maison</span></div>`;

  const une = `<div class="gz-feuille">
    ${bandeau('📰 La Gazette de N-TURF', 1)}
    <div class="gz-front">${VISIONS.map((v) => {
      const b = parType[v.type];
      return `<a class="gazette-card ${v.classe}" href="#p${v.page}" data-gz="${v.page - 1}"><small>${v.nom} · page ${v.page}</small><h2>${esc(b ? titreUne(b) : v.nom.replace(/^[^ ]+ /, ''))}</h2><p>${v.accroche}</p><strong>Tourner la page →</strong></a>`;
    }).join('')}</div>
    <aside class="gazette-encadre" style="text-align:center"><h3>🎧 Hervé et Patricia</h3><p>N-TURF.net vous présente Hervé et Patricia : écoutez-les vous parler des courses et de la passion du cheval, trot et galop, gratuitement et sans compte.</p><p><a href="/herve-et-patricia" style="display:inline-block;background:#0D1E3D;color:#fff;border:2px solid #E3B341;border-radius:999px;padding:10px 24px;font-weight:900;text-decoration:none">▶ Écouter Hervé et Patricia</a></p></aside>
    ${coursesUne ? `<div class="gz-reunion" style="margin-top:4px"><strong style="font-size:21px">Le programme du jour, réunion par réunion</strong><span class="gz-reunion-note">Toutes les réunions en page 2</span></div>${coursesUne}` : '<p style="font-family:Georgia,serif;font-size:17px;text-align:center">Le programme du jour arrive dans la matinée.</p>'}
    <div class="gz-pied"><span>La Gazette de N-TURF</span><span>Page 1 · La une</span></div>
  </div>`;

  const bCourses = parType['recap'];
  const bilanExtrait = bCourses ? (String(bCourses.texte || '').match(/<!--bilan-nturf-->([\s\S]*?)<!--\/bilan-nturf-->/) || [])[1] || '' : '';
  const pagesVisions = VISIONS.map((v) => {
    const b = parType[v.type];
    const dense = v.type === 'recap' && courses
      ? courses + (b ? `<p class="gazette-signature"><a href="${lienBillet(b)}">Le Journal des Courses complet dans le Journal N-TURF →</a></p>` : '')
      : b
        ? `<div class="gz-dense"><article class="billet"><div class="txt">${b.texte}</div></article></div><p class="gazette-signature"><a href="${lienBillet(b)}">Ce journal dans le Journal N-TURF →</a></p>`
        : `<section class="card"><p class="empty">Ce journal arrive dans la matinée, revenez dans un instant.</p></section>`;
    return `<div class="gz-feuille">
      ${bandeau(v.nom, v.page)}
      ${dense}
      <div class="gz-pied"><span>La Gazette de N-TURF — ${esc(date)}</span><span>Page ${v.page} / 6</span></div>
    </div>`;
  });

  // Notes d'hier en DERNIÈRE page (27/12/2026, Bruno) : le récapitulatif
  // course par course de la veille, bien visible au sommaire et en onglet.
  const hierIso = new Date(Date.parse(jourParis() + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  const hierFr = hierIso.split('-').reverse().join('-');
  const hierFr2 = hierIso.split('-').reverse().join('/');
  // Seulement les notes de la veille (28/12/2026, Bruno) : jamais celles d'avant-hier à la place.
  // Toutes les réunions de la veille (02/01/2027) : la réunion du Quinté est
  // publiée la première dans le Journal, donc ordre de création croissant.
  const notesHier = billets.filter((b) => /notes/i.test(b.titre || '')
      && ((b.titre || '').includes(hierFr) || (b.titre || '').includes(hierFr2)))
    .sort((a, b) => ((/récapitulatif complet/i.test(b.titre || '') ? 1 : 0) - (/récapitulatif complet/i.test(a.titre || '') ? 1 : 0)) || a.id - b.id);
  const pageNotes = `<div class="gz-feuille">
      ${bandeau('📝 Les notes d’hier', 6)}
      ${notesHier.length ? notesHier.map((n) => `<div class="gz-dense"><article class="billet"><h2 style="font-family:'Playfair Display',Georgia,serif;color:#0D1E3D;font-size:30px;margin:10px 0 4px">${esc(n.titre)}</h2><p class="note2">Par ${esc(n.auteur || 'N-TURF')} · récapitulatif course par course de la veille</p><div class="txt">${n.texte}</div></article></div><p class="gazette-signature"><a href="${lienBillet(n)}">Ces notes dans le Journal N-TURF →</a></p>`).join('')
        : '<aside class="gazette-encadre"><h3>📝 Les notes d’hier</h3><p>Le récapitulatif course par course de la veille arrive chaque matin, ici, en dernière page de la Gazette.</p></aside>'}
      <div class="gz-pied"><span>La Gazette de N-TURF — ${esc(date)}</span><span>Page 6 / 6 · Les notes d’hier</span></div>
    </div>`;

  const corps = `<div class="gazette-page" id="gzDebut">
    <nav class="gz-onglets" aria-label="Sommaire de la Gazette">
      <button type="button">📰 La une</button>
      <button type="button" class="pronos">🏇 Courses</button>
      <button type="button" class="pro">🐴 Pros</button>
      <button type="button" class="manager">🐎 Écuries</button>
      <button type="button" class="pronos">📒 Bilan</button>
      <button type="button" class="pronos">📝 Notes d’hier</button>
    </nav>
    <section class="gz-page">${une}</section>
    ${pagesVisions.map((p) => `<section class="gz-page">${p}</section>`).join('\n')}
    <section class="gz-page"><div class="gz-feuille">
      ${bandeau('📒 Le bilan N-TURF', 5)}
      <div class="gz-dense">${bilanExtrait || '<aside class="gazette-encadre" id="gaz-encadre"><h3>📒 Le bilan N-TURF d’hier</h3><p>Le bilan se prépare, revenez dans un instant : ticket test, cheval du jour, notes, repérés et podium du concours Quinté+.</p></aside>'}</div>
      <div class="gz-pied"><span>La Gazette de N-TURF — ${esc(date)}</span><span>Page 5 / 6 · Le bilan</span></div>
    </div></section>
    <section class="gz-page">${pageNotes}</section>
    <div class="gz-barre">
      <button type="button" id="gzPrec">◀ Page précédente</button>
      <button type="button" class="gz-num" id="gzNum" disabled>Page 1 / 6</button>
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
<title>La Gazette de N-TURF — le journal du jour, à feuilleter et imprimer</title>
<meta name="description" content="La Gazette de N-TURF : un seul journal, trois visions — courses et pronostics, professionnels, écuries Racing Life. Tableaux des partants course par course, à feuilleter chaque matin et à imprimer à la maison.">
<link rel="canonical" href="https://n-turf.net/gazette">
<meta property="og:title" content="La Gazette de N-TURF">
<meta property="og:description" content="Un seul journal, trois visions : la passion du cheval, avant tout.">
<meta property="og:image" content="https://n-turf.net/banniere.png">
<meta name="theme-color" content="#0D1E3D">
<link rel="manifest" href="/manifest.webmanifest?v=2">
<link rel="icon" href="/icone-nturf-192.png">
<link rel="stylesheet" href="/nturf.css?v=20261230audioalerte1">
<style>.billet .txt{line-height:1.5;overflow-wrap:anywhere}${CSS}</style></head>
<body data-page="gazette">
<main>
${corps}
</main>
<script src="/site.js?v=20261230audioalerte1"></script>
<script>${JS}
document.querySelectorAll('[data-gz]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();var n=parseInt(a.getAttribute('data-gz'),10);var b=document.querySelectorAll('.gz-onglets button')[n];if(b)b.click();});});
</script>
</body>
</html>`);
}
