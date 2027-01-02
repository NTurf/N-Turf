import { json, initDb, currentUser, peutHippo, noDb } from '../../_auth.js';
import { stockerAudioHerve, listerAudiosHerve, supprimerAudioHerve } from '../../_audio_herve.js';

// Dépôt direct d'un audio « Hervé et Patricia » depuis l'Administration
// (29/12/2026, demande de Bruno : le faire directement, sans embêter
// personne). Réservé à l'administrateur et aux membres qu'il a autorisés
// à publier, comme le reste de l'Administration. Le fichier part tel quel,
// il paraît tout de suite sur la page /herve-et-patricia, avec son lecteur.
const MAX = 6 * 1024 * 1024;

function entete(request, nom, defaut) {
  try {
    const v = decodeURIComponent(request.headers.get(nom) || '').trim();
    return (v || defaut).slice(0, 300);
  } catch (e) { return defaut; }
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutHippo(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  return json({ audios: await listerAudiosHerve(env.DB) });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutHippo(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length < 10000) return json({ erreur: 'Fichier audio trop petit ou illisible.' }, 400);
  if (bytes.length > MAX) return json({ erreur: 'Fichier audio trop gros : 6 mégaoctets au maximum, soit environ trois minutes en MP3.' }, 400);
  // MP3 (ID3 ou trame MPEG), M4A/MP4 (ftyp), OGG, WAV : on vérifie la tête
  // du fichier, pas seulement son nom.
  const tete = String.fromCharCode(...bytes.subarray(0, 12));
  const estMp3 = tete.startsWith('ID3') || (bytes[0] === 0xFF && (bytes[1] & 0xE0) === 0xE0);
  const estM4a = tete.slice(4, 8) === 'ftyp';
  const estOgg = tete.startsWith('OggS');
  const estWav = tete.startsWith('RIFF') && tete.slice(8, 12) === 'WAVE';
  if (!estMp3 && !estM4a && !estOgg && !estWav) {
    return json({ erreur: 'Ce fichier ne ressemble pas à un audio MP3, M4A, OGG ou WAV.' }, 400);
  }
  const type = estM4a ? 'audio/mp4' : estOgg ? 'audio/ogg' : estWav ? 'audio/wav' : 'audio/mpeg';
  const titre = entete(request, 'x-audio-titre', 'Hervé et Patricia');
  const texte = entete(request, 'x-audio-texte', '');
  const jour = entete(request, 'x-audio-jour', '').slice(0, 10);
  // Boutons rapides : la dernière minute, le Quinté, le course par course
  // rattaché à une réunion et une course, et le Super Pick 5 (02/01/2027,
  // Hervé publie lui-même, aujourd'hui ou demain, sans demander à Bruno).
  let categorie = entete(request, 'x-audio-categorie', 'derniere-minute');
  if (!['derniere-minute', 'quinte', 'course-par-course', 'super-pick-5'].includes(categorie)) categorie = 'derniere-minute';
  let reunion = parseInt(entete(request, 'x-audio-reunion', ''), 10);
  let course = parseInt(entete(request, 'x-audio-course', ''), 10);
  if (categorie === 'course-par-course') {
    if (!Number.isFinite(reunion) || reunion < 1 || reunion > 20 ||
        !Number.isFinite(course) || course < 1 || course > 20) {
      return json({ erreur: 'Pour le course par course, écris le numéro de la réunion et le numéro de la course, par exemple Réunion 1, Course 4.' }, 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) {
      return json({ erreur: 'Pour le course par course, choisis la date de la course.' }, 400);
    }
  } else {
    reunion = null; course = null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) {
      return json({ erreur: 'Choisis le jour de publication : publier aujourd\'hui ou publier demain.' }, 400);
    }
  }
  const r = await stockerAudioHerve(env.DB, { titre, texte, jour, type, categorie, reunion, course }, bytes);
  return json({ ok: true, id: r.id, taille: r.taille, audios: await listerAudiosHerve(env.DB) });
}

export async function onRequestDelete({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutHippo(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const id = parseInt(new URL(request.url).searchParams.get('id') || '', 10);
  if (!Number.isFinite(id)) return json({ erreur: 'Audio introuvable.' }, 400);
  await supprimerAudioHerve(env.DB, id);
  return json({ ok: true, audios: await listerAudiosHerve(env.DB) });
}
