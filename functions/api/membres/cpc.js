import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { cpcAvecCoeurs } from '../../_coeurs.js';
import { cpcVisiteur, cpcPublic, limitation, jourDe } from '../../_acces.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  // visiteur (04/12/2026) : les 3 premiers de chaque synthèse, sans coups de cœur ni notes
  const u = await currentUser(env.DB, request);
  const cpc = await cpcAvecCoeurs(env.DB, 'cpc', 'coeurs');
  // 15/12/2026 : membre qui n'a pas joué ce jour-là = 3 premiers aussi
  const lim = await limitation(env.DB, u, jourDe(cpc && cpc.date));
  return json({ cpc: lim ? cpcVisiteur(cpc, lim === 'jouer') : cpcPublic(cpc), visiteur: !u, jouer: lim === 'jouer' });
}
