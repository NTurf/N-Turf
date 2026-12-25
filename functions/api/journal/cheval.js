import { json, initDb, noDb } from '../../_auth.js';
import { notesDuCheval } from '../../_journal.js';

// Les notes du Journal qui citent un cheval (25/12/2026, Bruno) : public, pour la fiche du cheval
// GET /api/journal/cheval?nom=…&fam=Trot|Galop
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const q = new URL(request.url).searchParams;
  const nom = String(q.get('nom') || '').trim().slice(0, 80);
  const fam = ['Trot', 'Galop'].includes(q.get('fam')) ? q.get('fam') : null;
  if (!nom) return json({ notes: [] });
  try { return json({ notes: await notesDuCheval(env.DB, nom, fam) }); }
  catch (e) { return json({ notes: [] }); }
}
