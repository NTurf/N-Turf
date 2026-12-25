import { json, initDb, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { listeAnnuaire, ficheAnnuaire, avancerAnnuaire } from '../_annuaire.js';
import { PAYS, listeInt, ficheInt, avancerInt, estIdInt } from '../_annuaire_int.js';

// Annuaire automatique des entraîneurs et écuries (public, sans inscription)
// GET ?type=entraineur|ecurie&q=…&tri=victoires|nom|recent&page=0  ·  GET ?id=ent-…
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db);
  const q = new URL(request.url).searchParams;
  // pays (05/12/2026) : FR par défaut ; SE = annuaire suédois (ATG), jamais mélangé avec la France
  const pays = PAYS[String(q.get('pays') || '').toUpperCase()] ? String(q.get('pays')).toUpperCase() : 'FR';
  const typ = ['ecurie', 'jockey', 'eleveur'].includes(q.get('type')) ? q.get('type') : 'entraineur';
  const disc = ['Trot', 'Galop'].includes(q.get('disc')) ? q.get('disc') : null;
  if (q.get('id') && estIdInt(q.get('id'))) {
    const f = await ficheInt(db, q.get('id'));
    return f ? json(f) : json({ erreur: 'Fiche introuvable.' }, 404);
  }
  if (pays !== 'FR') {
    try { await avancerInt(db, pays, 2); } catch (e) { /* on avancera à la prochaine visite */ }
    return json(await listeInt(db, pays, typ, String(q.get('q') || '').trim().slice(0, 40), q.get('tri'), Math.max(0, parseInt(q.get('page') || '0', 10) || 0), disc));
  }
  // consultation d'une fiche : on avance plus (résultats récents d'abord) pour la montrer à jour
  try { await avancerAnnuaire(db, q.get('id') ? 8 : 2); } catch (e) { /* on avancera à la prochaine visite */ }
  if (q.get('id')) {
    const f = await ficheAnnuaire(db, q.get('id'));
    return f ? json(f) : json({ erreur: 'Fiche introuvable.' }, 404);
  }
  const type = ['ecurie', 'jockey', 'eleveur'].includes(q.get('type')) ? q.get('type') : 'entraineur';
  return json(await listeAnnuaire(db, type, String(q.get('q') || '').trim().slice(0, 40), q.get('tri'), Math.max(0, parseInt(q.get('page') || '0', 10) || 0), disc));
}
