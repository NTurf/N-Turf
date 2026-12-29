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
    return new Response(a.bytes, {
      headers: {
        'content-type': a.type || 'audio/mpeg',
        'content-length': String(a.bytes.length),
        'accept-ranges': 'none',
        'cache-control': 'public, max-age=86400',
      },
    });
  }
  const audios = await listerAudiosHerve(env.DB);
  return json({ audios });
}
