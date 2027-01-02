import { json, initDb, currentUser, peutPublier, peutHippo, lireContenu, ecrireContenu, noDb } from '../../_auth.js';

const RUBRIQUES = ['quinte', 'pick5', 'etquinte', 'etquinte-en', 'etpick5', 'etr1', 'etout', 'ettrot'];
function droit(u, g) {
  return peutHippo(u) && (peutPublier(u) || ['quinte', 'pick5', 'etquinte', 'etquinte-en', 'etpick5'].includes(g));
}

// Relit une image déjà déposée, pour que l'éditeur affiche les pages
// existantes avant d'en ajouter ou d'en retirer une : sans cela, publier
// repartait d'une liste vide et effaçait les anciennes pages.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  const q = new URL(request.url).searchParams;
  const g = RUBRIQUES.includes(q.get('g')) ? q.get('g') : null;
  if (!g || !droit(u, g)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const i = parseInt(q.get('i'), 10);
  if (!(i >= 0 && i < 40)) return json({ erreur: 'Numéro d\'image invalide.' }, 400);
  const att = q.get('attente') === '1';
  const img = await lireContenu(env.DB, (att ? 'hippo-img-att-' : 'hippo-img-') + g + '-' + i);
  if (!img || !img.data) return json({ erreur: 'Image introuvable.' }, 404);
  return json({ data: img.data });
}

// Enregistre une image des pages Hippodrome (administrateur seulement)
export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutHippo(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Données illisibles.' }, 400); }
  const g = RUBRIQUES.includes(b.g) ? b.g : null;
  if (!g) return json({ erreur: 'Rubrique inconnue.' }, 400);
  if (!droit(u, g)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const i = parseInt(b.i, 10);
  if (!(i >= 0 && i < 40)) return json({ erreur: 'Numéro d\'image invalide.' }, 400);
  if (typeof b.data !== 'string' || !b.data.startsWith('data:image/jpeg;base64,')) return json({ erreur: 'Image invalide.' }, 400);
  if (b.data.length > 1400000) return json({ erreur: 'Image trop lourde.' }, 400);
  const att = new URL(request.url).searchParams.get('attente') === '1';
  await ecrireContenu(env.DB, (att ? 'hippo-img-att-' : 'hippo-img-') + g + '-' + i, { data: b.data });
  return json({ ok: true });
}
