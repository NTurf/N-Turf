import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { cpcAvecCoeurs } from '../../_coeurs.js';
import { cpcVisiteur } from '../../_acces.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  // visiteur (04/12/2026) : les 3 premiers de chaque synthèse, sans coups de cœur ni notes
  const u = await currentUser(env.DB, request);
  const cpc = await cpcAvecCoeurs(env.DB, 'cpc', 'coeurs');
  return json({ cpc: u ? cpc : cpcVisiteur(cpc), visiteur: !u });
}
