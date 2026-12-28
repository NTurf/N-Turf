import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { cpcAvecCoeurs } from '../../_coeurs.js';
import { cpcVisiteur, cpcPublic, limitation, jourDe } from '../../_acces.js';
import { attacherCoeurJoueurs } from '../../_monte.js';
import { basculerCpcDuJour } from '../../_cpc.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  // visiteur (04/12/2026) : les 3 premiers de chaque synthèse, sans coups de cœur ni notes
  try { await basculerCpcDuJour(env.DB); } catch (e) { /* la journée préparée basculera au prochain passage */ }
  const u = await currentUser(env.DB, request);
  let cpc = await cpcAvecCoeurs(env.DB, 'cpc', 'coeurs');
  try { cpc = await attacherCoeurJoueurs(env.DB, cpc); } catch (e) { /* le 💛 ne bloque jamais les pronostics */ }
  // 15/12/2026 : membre qui n'a pas joué ce jour-là = 3 premiers aussi
  const lim = await limitation(env.DB, u, jourDe(cpc && cpc.date));
  return json({ cpc: lim ? cpcVisiteur(cpc, lim === 'jouer') : cpcPublic(cpc), visiteur: !u, jouer: lim === 'jouer' });
}
