import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { initConcours } from '../../_concours.js';
import { analyseGrilles } from '../../_grilles.js';
import { synthesesOuvertes, jourParis } from '../../_acces.js';
// Analyse des grilles de 5 à 8 chevaux (point 5C), publiée sur la page du Concours Quinté+.
// Visible par les joueurs qui ont validé leur pronostic du Quinté+ du jour (ou du lendemain, une fois la course du jour courue),
// et toujours par l'administrateur.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initConcours(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Réservé aux membres.', verrou: 'membre' }, 401);
  // participants du jour : concours Quinté+ (aujourd'hui ou demain, préparé le soir) ou une course à La Balançoire
  if (!(await synthesesOuvertes(env.DB, u, jourParis(1)))) return json({ erreur: 'Réservé aux participants du jour : joue aujourd\'hui le concours Quinté+ ou une course à La Balançoire pour voir l\'analyse des grilles.', verrou: 'prono' }, 403);
  return json(await analyseGrilles(env.DB));
}
