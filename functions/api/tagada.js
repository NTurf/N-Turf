import { json, initDb, noDb, currentUser } from '../_auth.js';
import { prepVideosVitrine, mediasTaGaDada, basculerLikeMedia, commentairesMedia,
  ajouterCommentaireMedia, retirerCommentaireMedia } from '../_videos_vitrine.js';

// TA-GA-DADA de N-TURF : défilement public des vidéos et photos validées,
// avec j'aime, commentaires et partage. Liker et commenter demandent un compte.
export async function onRequestGet({ env, request }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db);
  await prepVideosVitrine(db);
  const url = new URL(request.url);
  const com = url.searchParams.get('commentaires');
  if (com) {
    const liste = await commentairesMedia(db, com);
    if (!liste) return json({ erreur: 'Vidéo ou photo introuvable.' }, 404);
    const u = await currentUser(db, request);
    return json({ commentaires: liste, moi: u ? u.id : null, admin: !!(u && (u.role === 'admin' || u.moderateur)) });
  }
  const u = await currentUser(db, request);
  const medias = await mediasTaGaDada(db, 60, u ? u.id : 0);
  return json({ medias, total: medias.length, connecte: !!u });
}

export async function onRequestPost({ env, request }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db);
  await prepVideosVitrine(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Connecte-toi pour aimer et commenter dans TA-GA-DADA.', connexion: true }, 401);
  let b = {};
  try { b = await request.json(); } catch (e) { /* corps illisible */ }
  let r;
  if (b.action === 'like') r = await basculerLikeMedia(db, u, b.mediaId);
  else if (b.action === 'commentaire') r = await ajouterCommentaireMedia(db, u, b.mediaId, b.texte);
  else if (b.action === 'retirer-commentaire') r = await retirerCommentaireMedia(db, u, b.commentaireId);
  else return json({ erreur: 'Action inconnue.' }, 400);
  return json(r, r.erreur ? 400 : 200);
}
