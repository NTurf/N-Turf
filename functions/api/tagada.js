import { json, initDb, noDb, currentUser } from '../_auth.js';
import { publierCoupsDeCoeurDus } from '../_bruno_turfiste.js';
import { prepVideosVitrine, mediasTaGaDada, basculerLikeMedia, commentairesMedia,
  ajouterCommentaireMedia, retirerCommentaireMedia, signalerMedia, retirerVideo,
  basculerSuiviMedia, auteurSuiviMedia } from '../_videos_vitrine.js';

// TA-GA-DADA de N-TURF : défilement public des vidéos et photos publiées
// directement, avec j'aime, commentaires, partage et signalement (modération
// après coup). Aimer, commenter et signaler demandent un compte.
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
  // Bouton Suivre sur le profil d'un auteur (30/12/2026, Bruno).
  const auteur = url.searchParams.get('auteur');
  const auteurId = url.searchParams.get('auteurId');
  if (auteur || auteurId) {
    const u = await currentUser(db, request);
    const a = await auteurSuiviMedia(db, u ? u.id : 0, auteur, auteurId);
    if (!a) return json({ erreur: 'Membre introuvable.' }, 404);
    return json({ auteur: a, connecte: !!u, moi: u ? u.id : null });
  }
  await publierCoupsDeCoeurDus(db);
  const u = await currentUser(db, request);
  // Actualisation automatique du fil déjà ouvert : ?depuis=<dernier numéro
  // affiché> ne renvoie que les nouveautés, du plus récent au plus ancien.
  const depuis = Math.max(0, +url.searchParams.get('depuis') || 0);
  const medias = await mediasTaGaDada(db, depuis ? 20 : 60, u ? u.id : 0, depuis);
  return json({ medias, total: medias.length, depuis, connecte: !!u, moi: u ? u.id : null,
    admin: !!(u && (u.role === 'admin' || u.moderateur)) });
}

export async function onRequestPost({ env, request }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db);
  await prepVideosVitrine(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Connecte-toi pour aimer, commenter et signaler dans TA-GA-DADA.', connexion: true }, 401);
  let b = {};
  try { b = await request.json(); } catch (e) { /* corps illisible */ }
  let r;
  if (b.action === 'like') r = await basculerLikeMedia(db, u, b.mediaId);
  else if (b.action === 'suivre') r = await basculerSuiviMedia(db, u, b.userId);
  else if (b.action === 'commentaire') r = await ajouterCommentaireMedia(db, u, b.mediaId, b.texte);
  else if (b.action === 'retirer-commentaire') r = await retirerCommentaireMedia(db, u, b.commentaireId);
  else if (b.action === 'signaler') r = await signalerMedia(db, u, b.mediaId, b.motif);
  else if (b.action === 'retirer-media') r = await retirerVideo(db, u, b.mediaId);
  else return json({ erreur: 'Action inconnue.' }, 400);
  return json(r, r.erreur ? 400 : 200);
}
