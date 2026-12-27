import { json, initDb, currentUser, lireContenu, noDb } from '../../_auth.js';
import { quinteVisiteur, limitation, jourDe } from '../../_acces.js';
import { completerScoreQuinte } from '../../_quinte.js';

// Quinté complet pour les membres connectés ; un visiteur ne voit que les 3 premiers de la synthèse (04/12/2026)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  const q = await lireContenu(env.DB, 'quinte');
  const lim = await limitation(env.DB, u, jourDe(q && q.date)); // 15/12/2026 : membre qui n'a pas joué = 3 premiers
  // Cases colorées : journée saisie sur le site sans la page Score du fichier =
  // on reprend le dernier classement Score connu (27/12/2026).
  if (!lim && q) await completerScoreQuinte(env.DB, q);
  return json({ quinte: lim ? quinteVisiteur(q, lim === 'jouer') : q, visiteur: !u, jouer: lim === 'jouer' });
}
