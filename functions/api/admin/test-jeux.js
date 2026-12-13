import { peutBanc } from '../../_banc.js';
import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { preparer } from '../../_pmu.js';
import { avancerTest, lireTest } from '../../_test_jeux.js';
// Banc d'essai des jeux conseillés (12/12/2026) : réservé à l'administrateur. GET ?date=AAAA-MM-JJ (par défaut aujourd'hui)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await preparer(env.DB);
  const u = await currentUser(env.DB, request);
  if (!(await peutBanc(env.DB, u))) return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const q = new URL(request.url).searchParams.get('date');
  const jour = /^\d{4}-\d{2}-\d{2}$/.test(q || '') ? q : auj;
  try { await avancerTest(env.DB, jour, true); } catch (e) { /* on affiche ce qui est déjà enregistré */ }
  return json({ ...(await lireTest(env.DB, jour)), auj, maintenant: Date.now() });
}
