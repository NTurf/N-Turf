import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { initActeurs, TYPES, nettoyer, photosDe } from '../../_acteurs.js';

// Les Acteurs des courses : demandes d'accès et fiches (administrateur seul)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  const dem = await env.DB.prepare(`SELECT d.id, d.quand, d.type, d.nom, d.verif, d.message, d.hippo, d.user_id, us.pseudo, us.email
    FROM acteurs_demandes d LEFT JOIN users us ON us.id = d.user_id WHERE d.statut = 'attente' ORDER BY d.id`).all();
  const fr = await env.DB.prepare(`SELECT f.id, f.type, f.data, f.visible, f.masque, f.maj, f.maj_vue, f.user_id, us.pseudo
    FROM acteurs_fiches f LEFT JOIN users us ON us.id = f.user_id ORDER BY f.maj_vue, f.maj DESC, f.id`).all();
  const fiches = [];
  for (const f of fr.results || []) fiches.push({ id: f.id, type: f.type, visible: !!f.visible, masque: !!f.masque, maj: f.maj, nouveau: !f.maj_vue, pseudo: f.pseudo, user_id: f.user_id, ...JSON.parse(f.data), photos: await photosDe(env.DB, f.id) });
  return json({ demandes: dem.results || [], fiches });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande invalide.' }, 400); }
  const id = parseInt(b.id, 10);

  if (b.action === 'accepter' || b.action === 'refuser') {
    const d = await env.DB.prepare("SELECT * FROM acteurs_demandes WHERE id = ? AND statut = 'attente'").bind(id).first();
    if (!d) return json({ erreur: 'Demande introuvable ou déjà traitée.' }, 404);
    if (b.action === 'accepter') {
      const deja = await env.DB.prepare('SELECT id FROM acteurs_fiches WHERE user_id = ?').bind(d.user_id).first();
      if (!deja) {
        const kick = { eleveur: 'Éleveur', entraineur: 'Entraîneur', ecurie: 'Écurie de propriétaires', hippodrome: 'Société des courses' }[d.type] || '';
        await env.DB.prepare('INSERT INTO acteurs_fiches (user_id, type, data, visible, maj_vue) VALUES (?, ?, ?, 0, 1)')
          .bind(d.user_id, TYPES[d.type] ? d.type : 'eleveur', JSON.stringify(nettoyer({ nom: d.nom, sousTitre: kick, hippo: d.hippo || '' }))).run();
      }
    }
    await env.DB.prepare("UPDATE acteurs_demandes SET statut = ?, traite = datetime('now') WHERE id = ?").bind(b.action === 'accepter' ? 'acceptee' : 'refusee', id).run();
    return json({ ok: true });
  }
  const f = await env.DB.prepare('SELECT id FROM acteurs_fiches WHERE id = ?').bind(id).first();
  if (!f) return json({ erreur: 'Fiche introuvable.' }, 404);
  if (b.action === 'vu') { await env.DB.prepare('UPDATE acteurs_fiches SET maj_vue = 1 WHERE id = ?').bind(id).run(); return json({ ok: true }); }
  if (b.action === 'masquer') { await env.DB.prepare('UPDATE acteurs_fiches SET masque = ? WHERE id = ?').bind(b.masque ? 1 : 0, id).run(); return json({ ok: true }); }
  if (b.action === 'supprimer') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM acteurs_photos WHERE fiche_id = ?').bind(id),
      env.DB.prepare('DELETE FROM acteurs_fiches WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
