import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { initTd, statsContributeurs } from '../../_td.js';
// Statistiques des contributeurs du Ticket du jour : bilans publics, visibles de tous (04/12/2026)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initTd(env.DB);
  return json({ contributeurs: await statsContributeurs(env.DB) });
}
