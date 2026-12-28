import { json, initDb, currentUser, lireContenu, noDb, peutFanny } from '../../_auth.js';
import { preparer } from '../../_pmu.js';
import { resultatsFanny, bilanFanny } from '../../_fanny.js';
import { prepVideosVitrine, soumettreMediaDirect, mediasContexte, mesMediasContexte } from '../../_videos_vitrine.js';

// Les repérés de Fanny du jour même seulement, avec les arrivées du PMU.
// Si Fanny n'a rien publié aujourd'hui, aucun ancien repéré n'est renvoyé : seul son bilan reste visible.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await preparer(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Réservé aux membres.' }, 401);
  const auj = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });
  const iso = auj.split('/').reverse().join('-');
  const q = new URL(request.url).searchParams.get('date');
  let f = null;
  if (!q || q === iso) {
    f = await lireContenu(env.DB, 'fanny');
    if (!f || f.date !== auj) f = await lireContenu(env.DB, 'fanny-' + iso);
    if (!f || f.date !== auj) f = null;
  }
  let out = f;
  if (out) { try { out = await resultatsFanny(env.DB, f); } catch (e) {} }
  let bilan = null;
  try { bilan = await bilanFanny(env.DB); } catch (e) {}
  // Photos et vidéos de Fanny envoyées directement depuis le téléphone,
  // validées par Bruno (28/12/2026 : « certains comme Fanny font que par photos »)
  let medias = [], mesMedias = [];
  try {
    await prepVideosVitrine(env.DB);
    medias = await mediasContexte(env.DB, 'fanny', null, iso);
    if (peutFanny(u)) mesMedias = await mesMediasContexte(env.DB, u.id, 'fanny');
  } catch (e) { /* table pas encore là */ }
  return json({ fanny: out || null, bilan, date: auj, medias, mesMedias, peutFanny: peutFanny(u) });
}


// Envoi direct depuis le téléphone par Fanny (ou Bruno pour elle) : le fichier
// est chez l'hébergeur gratuit extérieur, qui a fabriqué le lien. Parution
// dans les Repérés de Fanny en publication directe, modération après coup.
export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await prepVideosVitrine(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Connecte-toi d’abord à ton compte.' }, 401);
  if (!peutFanny(u)) return json({ erreur: 'Réservé à Fanny.' }, 403);
  let b = {}; try { b = await request.json(); } catch (e) { return json({ erreur: 'Requête invalide.' }, 400); }
  const jourFr = (k = 0) => new Date(Date.now() + k * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  if (b.action === 'media_direct') {
    const r = await soumettreMediaDirect(env.DB, u, b,
      { contexte: 'fanny', joursAcceptes: u.role === 'admin' ? [b.jour] : [jourFr(0), jourFr(1)] });
    return r.erreur ? json(r, 400) : json(r);
  }
  if (b.action === 'media_supprimer') {
    const r = u.role === 'admin'
      ? await env.DB.prepare("DELETE FROM fm_videos WHERE id = ? AND contexte = 'fanny'").bind(+b.id || 0).run()
      : await env.DB.prepare("DELETE FROM fm_videos WHERE id = ? AND contexte = 'fanny' AND user_id = ?").bind(+b.id || 0, u.id).run();
    return json({ ok: !!(r.meta && r.meta.changes) });
  }
  return json({ erreur: 'Requête invalide.' }, 400);
}
