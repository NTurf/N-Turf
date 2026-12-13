import { json, initDb, currentUser, noDb, lireContenu, ecrireContenu } from '../../_auth.js';
// Accès au Banc d'essai (13/12/2026) : l'administrateur choisit les membres qui peuvent l'ouvrir (lecture seule).
// GET  → { liste: [{ id, pseudo }] }
// POST { pseudo }            → ajoute ce membre
// POST { id, retirer: true } → retire ce membre
async function liste(db) {
  const a = (await lireContenu(db, 'banc_acces')) || {};
  const ids = Array.isArray(a.ids) ? a.ids : [];
  const out = [];
  for (const id of ids) { const r = await db.prepare('SELECT id, pseudo FROM users WHERE id = ?').bind(id).first(); if (r) out.push({ id: r.id, pseudo: r.pseudo }); }
  return { ids, out };
}
export async function onRequest({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db);
  const u = await currentUser(db, request);
  if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  if (request.method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) { /* */ }
    const { ids } = await liste(db);
    if (b.retirer) {
      await ecrireContenu(db, 'banc_acces', { ids: ids.filter((x) => x !== +b.id) });
    } else {
      const p = String(b.pseudo || '').trim();
      if (!p) return json({ erreur: 'Écris un pseudo.' }, 400);
      const r = await db.prepare('SELECT id, pseudo FROM users WHERE lower(pseudo) = lower(?)').bind(p).first();
      if (!r) return json({ erreur: 'Aucun membre avec le pseudo « ' + p + ' ».' }, 404);
      if (!ids.includes(r.id)) ids.push(r.id);
      await ecrireContenu(db, 'banc_acces', { ids });
    }
  }
  return json({ liste: (await liste(db)).out });
}
