import { initDb, noDb, currentUser } from '../../_auth.js';
import { initActeurs } from '../../_acteurs.js';
import { octets } from '../../_image.js';

// Photo d'une fiche (?id=…), servie seulement si la fiche est publiée, ou à son propriétaire et à l'administrateur
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const id = parseInt(new URL(request.url).searchParams.get('id'), 10);
  const p = id ? await env.DB.prepare('SELECT p.data, p.ordre, f.visible, f.masque, f.user_id FROM acteurs_photos p JOIN acteurs_fiches f ON f.id = p.fiche_id WHERE p.id = ?').bind(id).first() : null;
  if (!p) return new Response('Introuvable', { status: 404 });
  const publique = p.visible && !p.masque && p.ordre < 900; // >= 900 : journée pas encore validée par Bruno
  if (!publique) {
    const u = await currentUser(env.DB, request);
    if (!u || (u.role !== 'admin' && u.id !== p.user_id)) return new Response('Introuvable', { status: 404 });
  }
  const bin = octets(p.data);
  return new Response(bin, { headers: { 'content-type': 'image/jpeg', 'cache-control': publique ? 'public, max-age=86400' : 'private, no-store' } });
}
