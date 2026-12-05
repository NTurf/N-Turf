import { initDb, noDb, currentUser } from '../../_auth.js';
import { prepAnnonces } from '../../_annonces.js';
import { octets } from '../../_image.js';

// Photo d'une petite annonce (?id=…) : publique si l'annonce est en ligne, sinon pour son auteur et l'administrateur
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await prepAnnonces(env.DB);
  const id = parseInt(new URL(request.url).searchParams.get('id'), 10);
  const p = id ? await env.DB.prepare("SELECT p.data, a.statut, a.user_id, a.expire > datetime('now') AS enligne FROM pa_photos p JOIN pa_annonces a ON a.id = p.annonce_id WHERE p.id = ?").bind(id).first() : null;
  if (!p) return new Response('Introuvable', { status: 404 });
  const publique = p.statut === 'publiee' && p.enligne;
  if (!publique) {
    const u = await currentUser(env.DB, request);
    if (!u || (u.role !== 'admin' && u.id !== p.user_id)) return new Response('Introuvable', { status: 404 });
  }
  return new Response(octets(p.data), { headers: { 'content-type': 'image/jpeg', 'cache-control': publique ? 'public, max-age=86400' : 'private, no-store' } });
}
