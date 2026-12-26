import { json, initDb, currentUser, lireContenu, noDb } from '../../_auth.js';
import { preparer } from '../../_pmu.js';
import { resultatsFanny, bilanFanny } from '../../_fanny.js';

// Les repérés de Fanny du jour même seulement, avec les arrivées du PMU.
// Si Fanny n'a rien publié aujourd'hui, aucun ancien repéré n'est renvoyé : seul son bilan reste visible.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await preparer(env.DB);
  if (!(await currentUser(env.DB, request))) return json({ erreur: 'Réservé aux membres.' }, 401);
  const auj = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });
  const iso = auj.split('/').reverse().join('-');
  const q = new URL(request.url).searchParams.get('date');
  let f = null;
  if (!q || q === iso) {
    f = await lireContenu(env.DB, 'fanny');
    if (!f || f.date !== auj) f = await lireContenu(env.DB, 'fanny-' + iso);
    if (!f || f.date !== auj) f = null;
  }
  let out = f;
  if (out) { try { out = await resultatsFanny(env.DB, f); } catch (e) {} }
  let bilan = null;
  try { bilan = await bilanFanny(env.DB); } catch (e) {}
  return json({ fanny: out || null, bilan, date: auj });
}
