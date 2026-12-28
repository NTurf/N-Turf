import { json, initDb, noDb } from '../_auth.js';
import { prepVideosVitrine, mediasTaGaDada } from '../_videos_vitrine.js';

// TA-GA-DADA de N-TURF : toutes les vidéos et photos validées de tout le monde,
// à faire défiler les unes après les autres. Lecture publique, comme la
// Vitrine ; l'envoi et la validation restent là où ils sont déjà.
export async function onRequestGet({ env }) {
  if (!env.DB) return noDb();
  const db = env.DB;
  await initDb(db);
  await prepVideosVitrine(db);
  const medias = await mediasTaGaDada(db, 60);
  return json({ medias, total: medias.length });
}
