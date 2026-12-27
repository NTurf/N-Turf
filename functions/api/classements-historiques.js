import { json, noDb } from '../_auth.js';

// Classements historiques publics (27/12/2026) : entraîneurs, drivers/jockeys et éleveurs
// depuis les agrégats 2014-2025 ; hippodromes depuis les courses connues du site, période dite.
const TYPES = ['entraineur', 'jockey', 'eleveur', 'hippodrome'];
const TRIS = { victoires: 'victoires', places: 'places', allocations: 'allocations' };
const MEMO = new Map();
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
  const tri = TRIS[q.get('tri')] || 'victoires';
  const ph = discs.map(() => '?').join(',');
  const cache = { 'cache-control': 'public, max-age=300, s-maxage=3600' };
  const cleMemo = [type,disc,annee||'',tri].join('|');
  const memo = MEMO.get(cleMemo);
  if (memo && Date.now() - memo.t < 3600000) return json(memo.d, 200, cache);

  if (type === 'hippodrome') {
    const filtreAnnee = annee ? " AND substr(jour, 1, 4) = ?" : '';
    const args = [...discs, ...(annee ? [String(annee)] : [])];
    const ordre = tri === 'places' ? 'reunions DESC, courses DESC' : tri === 'allocations' ? 'partants DESC, courses DESC' : 'courses DESC, partants DESC';
    const [rows, periode] = await Promise.all([
      db.prepare(`SELECT hippo AS nom,
          COUNT(DISTINCT jour || '-' || reunion || '-' || course) AS courses,
          COUNT(DISTINCT jour || '-' || reunion) AS reunions,
          COUNT(*) AS partants
        FROM an_partants
        WHERE hippo IS NOT NULL AND hippo <> '' AND place IS NOT NULL AND disc IN (${ph})${filtreAnnee}
        GROUP BY hippo ORDER BY ${ordre} LIMIT 50`).bind(...args).all(),
      db.prepare(`SELECT MIN(jour) AS debut, MAX(jour) AS fin FROM an_partants
        WHERE hippo IS NOT NULL AND hippo <> '' AND place IS NOT NULL AND disc IN (${ph})${filtreAnnee}`).bind(...args).first(),
    ]);
    let fiches = [];
    try {
      const data = await (await env.ASSETS.fetch(new URL('/data/hippodromes.json', request.url))).json();
      fiches = (data.hippodromes || []).filter((h) => (h.pays || 'FR') === 'FR');
    } catch (e) { /* liens à la prochaine visite */ }
    const parCle = new Map();
    for (const h of fiches) for (const v of [h.pmu, h.nom, h.ville, h.id]) if (v && !parCle.has(cle(v))) parCle.set(cle(v), h);
    const lignes = ((rows && rows.results) || []).map((r) => {
      const h = parCle.get(cle(r.nom));
      return { ...r, nom: h ? h.nom : r.nom, ville: h ? h.ville || '' : '', lien: h ? '/fiche-hippodrome.html?id=' + encodeURIComponent(h.id) : null };
    });
    const reponse = { type, disc, annee, tri, periode: periode || null, lignes,
      note: 'Hippodromes : courses françaises connues du site, période affichée. L’historique 2014-2025 par hippodrome n’est pas encore constitué.' };
    MEMO.set(cleMemo, { t: Date.now(), d: reponse });
    return json(reponse, 200, cache);
  }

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
