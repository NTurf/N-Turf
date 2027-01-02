import { json, initDb, noDb } from '../_auth.js';
import { listerAudiosHerve, lireAudioHerve } from '../_audio_herve.js';

// Lecture publique des audios « Hervé et Patricia » déposés depuis
// l'Administration : la liste pour la page, et le fichier audio lui-même
// quand on demande ?id=…&fichier=1. Gratuit, sans compte, comme la page.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const url = new URL(request.url);
  const id = parseInt(url.searchParams.get('id') || '', 10);
  if (url.searchParams.get('fichier') && Number.isFinite(id)) {
    const a = await lireAudioHerve(env.DB, id);
    if (!a) return json({ erreur: 'Audio introuvable.' }, 404);
    // Un audio déposé pour demain ne paraît que demain (02/01/2027).
    const auj = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
    if (a.jour && a.jour > auj) return json({ erreur: 'Audio introuvable.' }, 404);
    return new Response(a.bytes, {
      headers: {
        'content-type': a.type || 'audio/mpeg',
        'content-length': String(a.bytes.length),
        'accept-ranges': 'none',
        'cache-control': 'public, max-age=86400',
      },
    });
  }
  const filtre = {};
  const categorie = url.searchParams.get('categorie') || '';
  if (['derniere-minute', 'quinte', 'course-par-course', 'super-pick-5'].includes(categorie)) filtre.categorie = categorie;
  const jour = url.searchParams.get('jour') || '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(jour)) filtre.jour = jour;
  const reunion = parseInt(url.searchParams.get('reunion') || '', 10);
  if (Number.isFinite(reunion)) filtre.reunion = reunion;
  const course = parseInt(url.searchParams.get('course') || '', 10);
  if (Number.isFinite(course)) filtre.course = course;
  const auj = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  const audios = (await listerAudiosHerve(env.DB, filtre))
    .filter((a) => !a.jour || a.jour <= auj);
  return json({ audios });
}
