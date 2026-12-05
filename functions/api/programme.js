import { json, initDb, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { PAYS, programmeInt, avancerInt, completerMusique, syntheseInt } from '../_annuaire_int.js';

// Programme du jour d'un pays étranger (05/12/2026), public, sans inscription
// GET ?pays=SE|FI&jour=AAAA-MM-JJ (par défaut aujourd'hui ; demain est toujours proposé)
const jourParis = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  const q = new URL(request.url).searchParams;
  const pays = String(q.get('pays') || '').toUpperCase();
  if (!PAYS[pays]) return json({ erreur: 'Pays inconnu.' }, 400);
  const jour = /^\d{4}-\d{2}-\d{2}$/.test(q.get('jour') || '') ? q.get('jour') : jourParis(0);
  // synthèse N-TURF d'une course (05/12/2026) : ?synthese=<rid>, calculée à la demande quand on ouvre la course
  if (q.get('synthese')) return json((await syntheseInt(db, pays, String(q.get('synthese')))) || { erreur: 'Course inconnue.' });
  // quelques courses lues à chaque visite : le programme se complète tout seul (partants, puis arrivées)
  try { await avancerInt(db, pays, 4); } catch (e) { /* ATG indisponible : on montre ce qu'on a */ }
  try { await completerMusique(db, pays, 2, jour); } catch (e) { /* on complétera à la prochaine visite */ }
  return json(await programmeInt(db, pays, jour));
}
