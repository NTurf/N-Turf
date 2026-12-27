import { json, noDb } from '../_auth.js';
import { avancerHistoriqueHippodromes } from '../_hippo_histo.js';

// Classements historiques publics (27/12/2026) : entraîneurs, drivers/jockeys, éleveurs et
// hippodromes depuis les agrégats 2014-2025. Le rattrapage des hippodromes avance par lots
// aux visites de cette page ; la mention de limite ne disparaît qu'une fois le total vérifié.
const TYPES = ['entraineur', 'jockey', 'eleveur', 'hippodrome'];
const TRIS = { victoires: 'victoires', places: 'places', allocations: 'allocations' };
const TRIS_HIPPO = { victoires: 'courses', places: 'reunions', courses: 'courses', reunions: 'reunions', partants: 'partants', allocations: 'allocations' };
const MEMO = new Map();
let _fichesHippo = null;
const cle = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  // tables déjà créées par l'annuaire : aucun DDL ici, réponse rapide
  const q = new URL(request.url).searchParams;
  const type = TYPES.includes(q.get('type')) ? q.get('type') : 'entraineur';
  const disc = q.get('disc') === 'Galop' ? 'Galop' : 'Trot';
  const discs = disc === 'Trot' ? ['Trot'] : ['Plat', 'Obstacle'];
  const anneeBrute = parseInt(q.get('annee') || '', 10);
  const annee = anneeBrute >= 2014 && anneeBrute <= 2025 ? anneeBrute : null;
  const tri = type === 'hippodrome' ? (TRIS_HIPPO[q.get('tri')] || 'courses') : (TRIS[q.get('tri')] || 'victoires');
  const ph = discs.map(() => '?').join(',');
  const cache = { 'cache-control': 'public, max-age=300, s-maxage=3600' };
  const cleMemo = [type,disc,annee||'',tri].join('|');

  if (type === 'hippodrome') {
    let avancement = null;
    try { avancement = await avancerHistoriqueHippodromes(db, 31, 0); } catch (e) { /* rattrapage à la prochaine visite */ }
    const termine = !!(avancement && avancement.termine);
    const memo = MEMO.get(cleMemo);
    if (termine && memo && Date.now() - memo.t < 3600000) return json(memo.d, 200, cache);
    const filtreAnnee = annee ? ' AND annee = ?' : '';
    const args = [...discs, ...(annee ? [annee] : [])];
    let rows = { results: [] };
    try {
      rows = await db.prepare(`SELECT hippo AS nom, SUM(courses) AS courses, SUM(reunions) AS reunions,
          SUM(partants) AS partants, SUM(allocations) AS allocations
        FROM an_hippo_agregats WHERE disc IN (${ph})${filtreAnnee} GROUP BY hippo`).bind(...args).all();
    } catch (e) { /* agrégats à la prochaine visite */ }
    if (!_fichesHippo) {
      try {
        const data = await (await env.ASSETS.fetch(new URL('/data/hippodromes.json', request.url))).json();
        _fichesHippo = (data.hippodromes || []).filter((h) => (h.pays || 'FR') === 'FR');
      } catch (e) { /* liens à la prochaine visite */ }
    }
    const parCle = new Map();
    for (const h of (_fichesHippo || [])) for (const v of [h.pmu, h.nom, h.ville, h.id]) if (v && !parCle.has(cle(v))) parCle.set(cle(v), h);
    // Les écritures PMU d'un même hippodrome peuvent varier selon les années : on les réunit sur sa fiche.
    const parHippo = new Map();
    for (const r of ((rows && rows.results) || [])) {
      const h = parCle.get(cle(r.nom));
      const k = h ? h.id : cle(r.nom);
      const x = parHippo.get(k) || { nom: h ? h.nom : r.nom, ville: h ? h.ville || '' : '',
        lien: h ? '/fiche-hippodrome.html?id=' + encodeURIComponent(h.id) : null,
        courses: 0, reunions: 0, partants: 0, allocations: 0 };
      x.courses += +r.courses || 0; x.reunions += +r.reunions || 0;
      x.partants += +r.partants || 0; x.allocations += +r.allocations || 0;
      parHippo.set(k, x);
    }
    const lignes = [...parHippo.values()]
      .sort((a, b) => (b[tri] - a[tri]) || (b.courses - a.courses) || (b.reunions - a.reunions) || (b.allocations - a.allocations) || (b.partants - a.partants))
      .slice(0, 50);
    const reponse = { type, disc, annee, tri, avancement,
      periode: termine ? { debut: annee ? annee + '-01-01' : '2014-01-01', fin: annee ? annee + '-12-31' : '2025-12-31' } : null,
      lignes,
      note: termine
        ? 'Réunions françaises au programme PMU, historique complet de 2014 à 2025. Partants déclarés au programme. Les réunions hors programme PMU n’y figurent pas.'
        : 'Hippodromes : rattrapage 2014-2025 en cours' + (avancement ? ', ' + Number(avancement.faites || 0).toLocaleString('fr-FR') + ' / ' + Number(avancement.totalJours || 4383).toLocaleString('fr-FR') + ' jours et ' + Number(avancement.courses || 0).toLocaleString('fr-FR') + ' courses traités' : '') + '. Le classement se complète automatiquement, laissez cette page ouverte.' };
    if (termine) MEMO.set(cleMemo, { t: Date.now(), d: reponse });
    return json(reponse, 200, termine ? cache : { 'cache-control': 'no-store' });
  }

  const memo = MEMO.get(cleMemo);
  if (memo && Date.now() - memo.t < 3600000) return json(memo.d, 200, cache);

  const filtreAnnee = annee ? ' AND a.annee = ?' : '';
  const args = [type, ...discs, ...(annee ? [annee] : [])];
  const rows = await db.prepare(`SELECT p.id, p.nom, p.casaque, p.amateur,
      SUM(a.partants) AS partants, SUM(a.victoires) AS victoires,
      SUM(a.places) AS places, SUM(a.allocations) AS allocations
    FROM an_agregats a JOIN an_pros p ON p.id = a.pro_id
    WHERE p.type = ? AND p.masque = 0 AND a.disc IN (${ph})${filtreAnnee}
    GROUP BY p.id, p.nom, p.casaque, p.amateur
    ORDER BY ${tri} DESC, victoires DESC, places DESC, allocations DESC, partants DESC
    LIMIT 50`).bind(...args).all();
  const lignes = ((rows && rows.results) || []).map((r) => ({ ...r, lien: '/pro.html?id=' + encodeURIComponent(r.id) }));
  const reponse = { type, disc, annee, tri, periode: { debut: annee ? annee + '-01-01' : '2014-01-01', fin: annee ? annee + '-12-31' : '2025-12-31' }, lignes,
    note: 'Réunions françaises au programme PMU, historique complet de 2014 à 2025. Les réunions hors programme PMU n’y figurent pas.' };
  MEMO.set(cleMemo, { t: Date.now(), d: reponse });
  return json(reponse, 200, cache);
}
