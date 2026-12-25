import { json, initDb, currentUser, lireContenu, noDb } from '../../_auth.js';
import { coursesStatsVisiteur } from '../../_acces.js';
import { bilanCpc } from '../../_cpc.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  // statistiques publiques (04/12/2026) : un visiteur reçoit la synthèse masquée (voir coursesStatsVisiteur)
  const u = await currentUser(env.DB, request);
  const a = await lireContenu(env.DB, 'cpc_archive');
  let bilan = null;
  try { bilan = await bilanCpc(env.DB); } catch (e) { bilan = null; }
  if (!u && a && Array.isArray(a.courses)) return json({ archive: { ...a, courses: coursesStatsVisiteur(a.courses) }, bilan, visiteur: true });
  return json({ archive: a, bilan });
}
