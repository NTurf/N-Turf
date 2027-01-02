import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { octets, depuisCache, mettreEnCache } from '../../_image.js';

// Sert une image des pages Hippodrome aux membres connectés
// (décodage rapide + cache : l'adresse porte ?v=, qui change à chaque publication)
export async function onRequestGet(ctx) {
  const { request, env } = ctx;
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Connectez-vous pour voir cette page.' }, 401);
  const q = new URL(request.url).searchParams;
  const priv = { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' };
  const avecV = !!q.get('v');
  if (avecV) { const c = await depuisCache(request); if (c) return new Response(c.body, { headers: priv }); }
  const g = ['quinte', 'pick5', 'etquinte', 'etquinte-en', 'etpick5', 'etr1', 'etout', 'ettrot'].includes(q.get('g')) ? q.get('g') : 'quinte';
  const i = parseInt(q.get('i'), 10);
  const r = await env.DB.prepare('SELECT data FROM contenu WHERE cle = ?').bind('hippo-img-' + g + '-' + i).first();
  if (!r) return new Response('Introuvable', { status: 404 });
  const m = /"data"\s*:\s*"([^"]*)"/.exec(r.data);
  const bin = octets(m ? m[1] : (JSON.parse(r.data).data || ''));
  if (avecV) mettreEnCache(ctx, request, bin.slice());
  return new Response(bin, { headers: priv });
}
