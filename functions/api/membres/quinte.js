import { json, initDb, currentUser, lireContenu, noDb } from '../../_auth.js';
import { quinteVisiteur } from '../../_acces.js';

// Quinté complet pour les membres connectés ; un visiteur ne voit que les 3 premiers de la synthèse (04/12/2026)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  const q = await lireContenu(env.DB, 'quinte');
  return json({ quinte: u ? q : quinteVisiteur(q), visiteur: !u });
}
