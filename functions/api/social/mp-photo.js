// Photo d'un message privé (?id=…) : servie uniquement à l'expéditeur et au destinataire
// du message. Jamais publique, aucun passe-droit administrateur : introuvable (404)
// pour tout tiers et pour les déconnectés, même avec l'adresse directe.
import { initDb, currentUser, noDb } from '../../_auth.js';
import { prepSocial } from '../../_social.js';
import { octets } from '../../_image.js';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await prepSocial(db);
  const u = await currentUser(db, request);
  if (!u) return new Response('Introuvable', { status: 404 });
  const id = parseInt(new URL(request.url).searchParams.get('id'), 10);
  const p = id ? await db.prepare(`SELECT ph.data FROM mp_photos ph
    JOIN mp ON mp.id = ph.mp_id
    WHERE ph.id = ? AND (mp.de = ? OR mp.a = ?)`).bind(id, u.id, u.id).first() : null;
  if (!p) return new Response('Introuvable', { status: 404 });
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,/.exec(String(p.data || ''));
  return new Response(octets(p.data), { headers: { 'content-type': m ? m[1] : 'image/jpeg',
    'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
}
