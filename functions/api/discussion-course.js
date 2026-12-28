import { json, initDb, noDb, currentUser } from '../_auth.js';
import { cibleDiscussion, discussionCourse, ecrireDiscussionCourse,
  supprimerDiscussionCourse, signalerDiscussionCourse } from '../_discussion_course.js';

// Mini discussion de la course (28/12/2026, Bruno) : avant ou après la course,
// messages immédiats, sans validation et sans fer à gagner. Lecture pour tous,
// écriture pour les membres connectés. Séparé des commentaires Turf Manager.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const q = new URL(request.url).searchParams;
  const cible = cibleDiscussion({ pays: q.get('pays'), jour: q.get('jour'),
    reunion: q.get('reunion'), course: q.get('course') });
  if (!cible) return json({ erreur: 'Course inconnue.' }, 400);
  const u = await currentUser(env.DB, request);
  return json({ messages: await discussionCourse(env.DB, cible, u),
    connecte: !!u, pseudo: u ? u.pseudo : null });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Connecte-toi d\'abord pour participer à la discussion.' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande invalide.' }, 400); }
  const r = b.action === 'supprimer' ? await supprimerDiscussionCourse(env.DB, u, b.id)
    : b.action === 'signaler' ? await signalerDiscussionCourse(env.DB, u, b.id)
    : await ecrireDiscussionCourse(env.DB, u, b);
  return json(r, r.erreur ? 400 : 200);
}
