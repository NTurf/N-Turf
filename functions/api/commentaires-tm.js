import { json, initDb, noDb, currentUser } from '../_auth.js';
import { prepEcurie } from '../_ecurie.js';
import { commentairesTM, ecrireCommentaireTM, supprimerCommentaireTM, mesCommentairesTM, mesSelectionsUnParCourse, COM_PRIME, COM_MOTS } from '../_commentaires_tm.js';
import { jourParis } from '../_acces.js';

// Commentaires Turf Manager seulement (28/12/2026, Bruno) : course de ses chevaux,
// ses montes et ses chevaux du concours Turf Manager. Rien sur les pronostics. Lecture publique des commentaires validés ; écriture pour les
// joueurs connectés, validation par Bruno, prime en fers après validation.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await prepEcurie(env.DB);
  const q = new URL(request.url).searchParams;
  const cibles = String(q.get('cibles') || '').split(',').map((s) => s.trim()).filter(Boolean);
  const u = await currentUser(env.DB, request);
  let ecurie = null;
  if (u) { try { ecurie = ((await env.DB.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(u.id).first()) || {}).nom || null; } catch (e) { /* pas encore d'écurie */ } }
  const rep = { commentaires: await commentairesTM(env.DB, cibles, u),
    connecte: !!u, pseudo: u ? u.pseudo : null, ecurie, prime: COM_PRIME, mots: COM_MOTS };
  // Page « Mes commentaires » : ses commentaires déjà écrits et ses chevaux
  // sélectionnés dans « Un cheval par course », hier, aujourd'hui et demain.
  if (q.get('mes') === '1' && u) {
    const jours = [jourParis(-1), jourParis(0), jourParis(1)];
    rep.jours = { hier: jours[0], aujourdhui: jours[1], demain: jours[2] };
    rep.mesCommentaires = await mesCommentairesTM(env.DB, u);
    rep.selectionsUnParCourse = await mesSelectionsUnParCourse(env.DB, u.id, jours);
  }
  return json(rep);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await prepEcurie(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Connecte-toi d\'abord pour commenter.' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande invalide.' }, 400); }
  const r = b.action === 'supprimer'
    ? await supprimerCommentaireTM(env.DB, u, b.id)
    : await ecrireCommentaireTM(env.DB, u, b);
  return json(r, r.erreur ? 400 : 200);
}
