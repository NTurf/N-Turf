import { json, initDb, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { listeAnnuaire, ficheAnnuaire, avancerAnnuaire } from '../_annuaire.js';

// Annuaire automatique des entraîneurs et écuries (public, sans inscription)
// GET ?type=entraineur|ecurie&q=…&tri=victoires|nom|recent&page=0  ·  GET ?id=ent-…
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  const q = new URL(request.url).searchParams;
  try { await avancerAnnuaire(db, 2); } catch (e) { /* on avancera à la prochaine visite */ }
  if (q.get('id')) {
    const f = await ficheAnnuaire(db, q.get('id'));
    return f ? json(f) : json({ erreur: 'Fiche introuvable.' }, 404);
  }
  const type = ['ecurie', 'jockey', 'eleveur'].includes(q.get('type')) ? q.get('type') : 'entraineur';
  return json(await listeAnnuaire(db, type, String(q.get('q') || '').trim().slice(0, 40), q.get('tri'), Math.max(0, parseInt(q.get('page') || '0', 10) || 0)));
}
