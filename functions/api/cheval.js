import { json, initDb, noDb } from '../_auth.js';
import { preparer } from '../_pmu.js';
import { prepAnnuaire } from '../_annuaire.js';
import { PAYS, prepInt } from '../_annuaire_int.js';
import { ficheCheval, listeChevaux, apercuCheval } from '../_chevaux.js';
import { avancerAnnuaire } from '../_annuaire.js';
import { avancerInt } from '../_annuaire_int.js';

// Les chevaux (05/12/2026) : public, sans inscription
// GET ?nom=…&pays=FR|SE…&d=Trot|Galop → la fiche · GET ?liste=1&pays=…&q=…&d=… → l'annuaire (recherche, ou les derniers gagnants)
export async function onRequestGet({ request, env, waitUntil }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db); await prepAnnuaire(db); await prepInt(db);
  const q = new URL(request.url).searchParams;
  const p = String(q.get('pays') || 'FR').toUpperCase(), pays = p === 'FR' || PAYS[p] ? p : 'FR';
  const d = ['Trot', 'Galop'].includes(q.get('d')) ? q.get('d') : null;
  // Aperçu au survol (28/12/2026, Bruno) : lecture légère, sans avancer les files.
  if (q.get('apercu')) return json(await apercuCheval(db, q.get('nom'), d, !!q.get('remplir')) || { nom: q.get('nom') || '', courses: [] });
  try { const p = (pays === 'FR' ? avancerAnnuaire(db, 3) : avancerInt(db, pays, 2)).catch(() => {}); if (waitUntil) waitUntil(p); } catch (e) {}
  if (q.get('liste')) return json(await listeChevaux(db, pays, q.get('q'), d));
  const f = await ficheCheval(db, pays, q.get('nom'), d);
  return f ? json(f) : json({ erreur: 'Cheval introuvable.' }, 404);
}
