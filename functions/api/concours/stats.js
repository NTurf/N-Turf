import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { initConcours } from '../../_concours.js';
import { statsConcours } from '../../_concours_stats.js';
import { synthesesOuvertes, jourParis } from '../../_acces.js';

// Statistiques du concours Quinté+ : fiche de chaque participant, tableau comparatif, classements par spécialité.
// Réservé aux membres connectés. Aucune donnée personnelle (pas d'e-mail) : seulement pseudos et performances.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db); await initConcours(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Réservé aux membres.' }, 401);
  // fiches des autres et classements : participants du jour seulement (chacun garde toujours la sienne)
  const ouvert = await synthesesOuvertes(db, u, jourParis(1));
  const periode = ['mois','moisPrecedent','annee','anneePrecedente','tout'].includes(new URL(request.url).searchParams.get('periode')) ? new URL(request.url).searchParams.get('periode') : 'mois';
  const s = await statsConcours(db, periode);
  const moi = s.joueurs.find((x) => x.id === u.id);
  if (!ouvert) {
    const mien = moi ? { ...moi } : null; if (mien) delete mien.id;
    return json({ verrou: true, joueurs: mien ? [mien] : [], moi: moi ? moi.pseudo : null });
  }
  s.joueurs.forEach((x) => { delete x.id; });
  return json({ ...s, moi: moi ? moi.pseudo : null });
}
