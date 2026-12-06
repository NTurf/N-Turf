import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { preparer } from '../../_pmu.js';
import { avancerPcif, lirePcif } from '../../_presse_cif.js';

// Étude « Presse · Coef · Indice » du Quinté+ (automatique, 06/12/2026) : classements du jour et bilan depuis le début
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Connectez-vous pour voir cette page.' }, 401);
  try { await avancerPcif(db); } catch (e) { /* on montre ce qui est déjà gardé */ }
  try { return json(await lirePcif(db)); }
  catch (e) { return json({ erreur: 'Étude indisponible pour le moment.' }, 502); }
}
