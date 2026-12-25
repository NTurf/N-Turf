import { json, initDb, currentUser, peutPublier, noDb } from '../../_auth.js';
import { stockerQuinteFichier } from '../../_quinte_fichier.js';

// Réception du fichier Quinté de Bruno tel quel (Administration seulement) :
// conservé en privé, macros comprises et jamais exécutées, pour que l'export
// lui rende SON fichier à l'identique, valeurs corrigées aux mêmes endroits.
export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length < 1000 || bytes.length > 15 * 1024 * 1024 || bytes[0] !== 0x50 || bytes[1] !== 0x4B) {
    return json({ erreur: 'Fichier illisible ou trop gros.' }, 400);
  }
  let nom = 'N-Turf_Quinte.xlsm';
  try { nom = decodeURIComponent(request.headers.get('x-fichier-nom') || nom).replace(/[^\w.\- ]+/g, '_'); } catch (e) { /* nom par défaut */ }
  if (!/\.xlsm$/i.test(nom)) nom = nom.replace(/\.[^.]*$/, '') + '.xlsm';
  const r = await stockerQuinteFichier(env.DB, nom, bytes);
  return json({ ok: true, taille: r.taille });
}
