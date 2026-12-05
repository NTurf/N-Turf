import { json, initDb, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { avancerRepart, bilanRepart, detailRepart } from '../_repart.js';

// Simulation « répartition simple gagnant » (20 € sur les 3 premiers de la synthèse, chaque course) : public, sans inscription
// GET → bilans (jour, semaine, mois, depuis le début, jour par jour) · GET ?jour=AAAA-MM-JJ → le détail course par course
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  try { await avancerRepart(db, 2); } catch (e) { /* on avancera à la prochaine visite */ }
  const q = new URL(request.url).searchParams, j = q.get('jour'), disc = ['Trot', 'Galop'].includes(q.get('disc')) ? q.get('disc') : null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(j || '')) return json({ jour: j, courses: await detailRepart(db, j, disc) });
  return json(await bilanRepart(db, disc));
}
