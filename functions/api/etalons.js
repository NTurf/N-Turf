import { json, initDb, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { prepAnnuaire } from '../_annuaire.js';
import { prepChevaux, ficheCheval } from '../_chevaux.js';

// Les étalons (Bruno, 18/12/2026, maquette « pressbook » validée) : public, sans inscription.
// Tout est calculé à partir des chevaux vus sur nos courses (ch_fiches : origines, gains ; an_partants : courses courues).
// GET ?d=Trot|Galop[&q=début du nom] → la liste des étalons (par gains de leurs produits)
// GET ?nom=…&d=Trot|Galop → la fiche : ses chiffres, ses produits, où ils réussissent, ses origines si on les connaît
let _idx = false;

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db); await prepAnnuaire(db); await prepChevaux(db);
  if (!_idx) { try { await db.prepare('CREATE INDEX IF NOT EXISTS ch_fiches_pere ON ch_fiches (pays, fam, pere)').run(); } catch (e) { /* */ } _idx = true; }
  const q = new URL(request.url).searchParams;
  const fam = q.get('d') === 'Galop' ? 'Galop' : 'Trot';
  const nom = String(q.get('nom') || '').trim().toUpperCase().slice(0, 60);

  if (!nom) {
    const motif = String(q.get('q') || '').trim().toUpperCase().replace(/[%_]/g, '').slice(0, 40);
    const L = (await db.prepare(`SELECT pere AS nom, COUNT(*) AS produits, SUM(courses) AS courses, SUM(victoires) AS victoires, SUM(places) AS places, SUM(gains) AS gains
      FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pere IS NOT NULL AND pere != ''` + (motif ? ' AND pere LIKE ?' : '') + `
      GROUP BY pere ORDER BY gains DESC LIMIT ` + (motif ? 60 : 200)).bind(...(motif ? [fam, motif + '%'] : [fam])).all()).results || [];
    return json({ fam, etalons: L }, 200, { 'cache-control': 'public, max-age=3600' });
  }

  const tot = await db.prepare(`SELECT COUNT(*) AS produits, SUM(courses) AS courses, SUM(victoires) AS victoires, SUM(places) AS places, SUM(gains) AS gains
    FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pere = ?`).bind(fam, nom).first();
  if (!tot || !tot.produits) return json({ erreur: 'Étalon introuvable : aucun de ses produits n\'a encore couru sur nos courses.' }, 404);
  const meilleurs = (await db.prepare(`SELECT nom, sexe, age, mere, pmere, courses, victoires, places, gains FROM ch_fiches
    WHERE pays = 'FR' AND fam = ? AND pere = ? ORDER BY gains DESC LIMIT 10`).bind(fam, nom).all()).results || [];
  // seulement les courses de leur discipline (un homonyme de l'autre discipline ne compte pas)
  const FAMSQL = fam === 'Trot' ? "p.disc = 'Trot'" : "p.disc != 'Trot'";
  // où ils réussissent : par discipline, sur les courses vues par le site
  let disc = [];
  try {
    disc = ((await db.prepare(`SELECT COALESCE(p.spec, p.disc) AS disc, COUNT(*) AS courses, SUM(CASE WHEN p.place = 1 THEN 1 ELSE 0 END) AS victoires,
      SUM(CASE WHEN p.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS places FROM an_partants p
      WHERE ` + FAMSQL + ` AND p.cheval IN (SELECT nom FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pere = ?) GROUP BY COALESCE(p.spec, p.disc) ORDER BY courses DESC`).bind(fam, nom).all()).results || [])
      .map((x) => ({ ...x, nom: x.disc || '?' }));
  } catch (e) { /* */ }
  // et par distance (trot : jusqu'à 2 150 m, 2 175 à 2 700 m, au-delà ; galop : jusqu'à 1 600 m, 1 650 à 2 100 m, au-delà)
  let dist = [];
  try {
    const [c1, c2] = fam === 'Trot' ? [2150, 2700] : [1600, 2100];
    const lab = fam === 'Trot' ? ['Jusqu\'à 2 150 m', '2 175 à 2 700 m', 'Plus de 2 700 m'] : ['Jusqu\'à 1 600 m', '1 650 à 2 100 m', 'Plus de 2 100 m'];
    const R = (await db.prepare(`SELECT CASE WHEN p.dist <= ? THEN 0 WHEN p.dist <= ? THEN 1 ELSE 2 END AS k, COUNT(*) AS courses,
      SUM(CASE WHEN p.place = 1 THEN 1 ELSE 0 END) AS victoires, SUM(CASE WHEN p.place BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS places FROM an_partants p
      WHERE p.dist > 0 AND ` + FAMSQL + ` AND p.cheval IN (SELECT nom FROM ch_fiches WHERE pays = 'FR' AND fam = ? AND pere = ?) GROUP BY k ORDER BY k`).bind(c1, c2, fam, nom).all()).results || [];
    dist = R.map((x) => ({ ...x, nom: lab[x.k] }));
  } catch (e) { /* */ }
  // pères de mère qui lui réussissent le mieux (les « affinités »), dès qu'on les connaît
  let affinites = [];
  try {
    affinites = (await db.prepare(`SELECT pmere AS nom, COUNT(*) AS produits, SUM(victoires) AS victoires, SUM(gains) AS gains FROM ch_fiches
      WHERE pays = 'FR' AND fam = ? AND pere = ? AND pmere IS NOT NULL AND pmere != '' GROUP BY pmere HAVING COUNT(*) >= 2 ORDER BY gains DESC LIMIT 6`).bind(fam, nom).all()).results || [];
  } catch (e) { /* */ }
  // ses meilleures juments (18/12/2026) : les poulinières qui lui ont donné les meilleurs produits (trot et galop)
  let juments = [];
  try {
    juments = (await db.prepare(`SELECT mere AS nom, MAX(pmere) AS pmere, COUNT(*) AS produits, SUM(victoires) AS victoires, SUM(gains) AS gains FROM ch_fiches
      WHERE pays = 'FR' AND fam = ? AND pere = ? AND mere IS NOT NULL AND mere != '' GROUP BY mere ORDER BY gains DESC LIMIT 8`).bind(fam, nom).all()).results || [];
  } catch (e) { /* */ }
  // l'étalon lui-même : ses origines et sa carrière, s'il est connu du site
  let lui = null;
  try { const f = await ficheCheval(db, 'FR', nom, fam); if (f && !f.erreur) lui = f; } catch (e) { /* */ }
  return json({ fam, nom, total: tot, meilleurs, disc, dist, affinites, juments, lui }, 200, { 'cache-control': 'public, max-age=1800' });
}
