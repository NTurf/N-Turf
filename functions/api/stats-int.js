import { json, initDb, currentUser, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { PAYS } from '../_annuaire_int.js';
import { avancerBilanInt, bilanInt } from '../_bilan_int.js';
import { synthesesOuvertes, jourParis } from '../_acces.js';

// Statistiques des synthèses à l'étranger (05/12/2026) : même schéma que la page Statistiques française.
// GET ?pays=SE&src=nturf|membres — réservé aux membres connectés (comme les statistiques françaises) ;
// la synthèse des membres : réservée aux participants du jour, à l'administrateur et aux modérateurs (même règle que la France).
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Réservé aux membres.' }, 401);
  const q = new URL(request.url).searchParams;
  const pays = String(q.get('pays') || '').toUpperCase();
  if (!PAYS[pays]) return json({ erreur: 'Pays inconnu.' }, 400);
  const src = q.get('src') === 'membres' ? 'membres' : 'nturf';
  if (src === 'membres' && !(await synthesesOuvertes(db, u, jourParis(1)))) return json({ verrou: true, pays, src });
  try { await avancerBilanInt(db, 3); } catch (e) { /* on avancera à la prochaine visite */ }
  const disc = ['Trot', 'Galop'].includes(q.get('disc')) ? q.get('disc') : null;
  return json(await bilanInt(db, pays, src, disc));
}
