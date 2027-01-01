import { json, initDb, noDb } from '../_auth.js';
import { initConcours, parisJour, bornesMois, classement } from '../_concours.js';
import { cache, preparer } from '../_pmu.js';

// Médailles du mois : les 3 premiers membres du concours Quinté+ (Globe de Cristal)
// et les 3 premiers de La Balançoire (jeu virtuel). Affichées à côté de leur pseudo sur tout le site.
// Les joueurs du site (TCR, ALGO…) n'ont jamais de médaille.
export async function onRequestGet({ env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  // calculé au plus une fois toutes les 10 minutes pour tout le site (et non à chaque page ouverte)
  await initDb(db); await preparer(db);
  const out = await cache(db, 'medailles-' + new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }).slice(0, 7), 600, () => calculer(db));
  return json(out, 200, { 'cache-control': 'public, max-age=300' });
}

async function calculer(db) {
  const out = { quinte: {}, pronos: {} };
  try {
    await initDb(db); await initConcours(db);
    const [m1, m2] = bornesMois(parisJour());
    const L = (await classement(db, m1, m2, true)).liste.filter((x) => !x.robot).slice(0, 3);
    L.forEach((x, i) => { out.quinte[x.pseudo] = i + 1; });
  } catch (e) {}
  // La Balançoire (jeu virtuel) : les 3 meilleurs du mois au net à masse égale (1 neurone par combinaison), 20 paris minimum
  try {
    const mois = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }).slice(0, 7);
    const r = await db.prepare(`SELECT u.pseudo, COUNT(*) AS n, SUM(CASE WHEN p.mise > 0 THEN COALESCE(p.gains, 0) / p.mise ELSE 0 END) - SUM(p.nb) AS net
      FROM bj_paris p JOIN users u ON u.id = p.user_id WHERE p.statut IN ('gagne', 'perdu') AND u.banni = 0 AND substr(p.jour, 1, 7) = ?
      GROUP BY p.user_id HAVING n >= 20 ORDER BY net DESC LIMIT 3`).bind(mois).all();
    (r.results || []).forEach((x, i) => { if (x.net > 0) out.pronos[x.pseudo] = i + 1; });
  } catch (e) {}
  return out;
}
