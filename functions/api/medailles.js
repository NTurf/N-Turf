import { json, initDb, noDb } from '../_auth.js';
import { initConcours, parisJour, bornesMois, classement } from '../_concours.js';
import { cache, preparer } from '../_pmu.js';

// Médailles du mois : les 3 premiers membres du concours Quinté+ (Globe de Cristal)
// et les 3 premiers des Pronos des membres. Affichées à côté de leur pseudo sur tout le site.
// Les joueurs du site (TCR, ALGO…) n'ont jamais de médaille.
export async function onRequestGet({ env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  // calculé au plus une fois toutes les 10 minutes pour tout le site (et non à chaque page ouverte)
  await initDb(db); await preparer(db);
  const out = await cache(db, 'medailles', 600, () => calculer(db));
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
  // Pronos des membres supprimés le 30/11/2026 : plus de médailles de ce côté pour l'instant
  return out;
}
