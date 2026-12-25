// Photo d'une étape du fil de vie (?id=…) : publique seulement si l'étape est publique ;
// sinon servie uniquement à l'auteur et aux membres actifs du salon de l'étape.
// Jamais servie sans vérifier l'appartenance ; introuvable (404) pour tout autre, administrateur compris.
import { initDb, currentUser, noDb } from '../../_auth.js';
import { initSalon, membreActif } from '../../_salon.js';
import { octets } from '../../_image.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await initSalon(db);
  const id = parseInt(new URL(request.url).searchParams.get('id'), 10);
  const p = id ? await db.prepare(`SELECT ph.data, e.public, e.salon_id, e.auteur FROM salon_photos ph
    JOIN cheval_etapes e ON e.photo_id = ph.id WHERE ph.id = ?`).bind(id).first() : null;
  if (!p) return new Response('Introuvable', { status: 404 });
  if (!p.public) {
    const u = await currentUser(db, request);
    if (!u || (u.id !== p.auteur && !(await membreActif(db, p.salon_id, u.id))))
      return new Response('Introuvable', { status: 404 });
  }
  return new Response(octets(p.data), { headers: { 'content-type': 'image/jpeg',
    'cache-control': p.public ? 'public, max-age=86400' : 'private, no-store' } });
}
