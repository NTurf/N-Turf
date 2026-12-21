import { initDb, noDb, currentUser } from '../../_auth.js';
import { prepJournal } from '../../_journal.js';
import { octets } from '../../_image.js';

// Photo d'un reportage (?id=…) : publique quand le reportage est publié, sinon pour son auteur et l'administrateur
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await prepJournal(env.DB);
  const id = parseInt(new URL(request.url).searchParams.get('id'), 10) || 0;
  const p = await env.DB.prepare('SELECT p.data, p.uid, b.statut FROM billet_photos p LEFT JOIN billets b ON b.id = p.billet WHERE p.id = ?').bind(id).first();
  if (!p) return new Response('Introuvable', { status: 404 });
  const publique = p.statut === 'publie';
  if (!publique) {
    const u = await currentUser(env.DB, request);
    if (!u || (u.role !== 'admin' && u.id !== p.uid)) return new Response('Introuvable', { status: 404 });
  }
  return new Response(octets(p.data), { headers: { 'content-type': 'image/jpeg', 'cache-control': publique ? 'public, max-age=86400' : 'private, no-store' } });
}
