// Audios « Hervé et Patricia » déposés depuis l'Administration (29/12/2026,
// demande de Bruno : pouvoir le faire directement, sans embêter personne).
// Même rangement que le fichier Quinté : l'audio est conservé dans la base
// du site, découpé en morceaux de texte, puis relu tel quel par le lecteur
// de la page /herve-et-patricia. Aucun hébergeur extérieur, aucun coût en
// plus : un audio d'une à trois minutes tient en quelques dizaines de
// morceaux, et on ne garde que les derniers audios publiés.
export async function initAudioHerve(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS hp_audios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      titre TEXT NOT NULL, texte TEXT NOT NULL DEFAULT '',
      jour TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT 'audio/mpeg',
      taille INTEGER NOT NULL, maj TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hp_audio_morceaux (
      audio_id INTEGER NOT NULL, idx INTEGER NOT NULL, data TEXT NOT NULL,
      PRIMARY KEY (audio_id, idx))`),
  ]);
}

const MORCEAU = 60000;
const MAX_AUDIOS = 12;
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
function deb64(t) {
  const s = atob(t), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function stockerAudioHerve(db, { titre, texte, jour, type }, bytes) {
  await initAudioHerve(db);
  const ins = await db.prepare(
    'INSERT INTO hp_audios (titre, texte, jour, type, taille) VALUES (?, ?, ?, ?, ?)'
  ).bind(titre, texte || '', jour || '', type || 'audio/mpeg', bytes.length).run();
  const id = ins.meta.last_row_id;
  const morceaux = [];
  for (let i = 0; i < bytes.length; i += MORCEAU) morceaux.push(b64(bytes.subarray(i, i + MORCEAU)));
  await db.batch(morceaux.map((m, i) =>
    db.prepare('INSERT INTO hp_audio_morceaux (audio_id, idx, data) VALUES (?, ?, ?)').bind(id, i, m)));
  // On ne garde que les derniers audios : la base reste légère.
  const vieux = ((await db.prepare(
    'SELECT id FROM hp_audios ORDER BY id DESC LIMIT -1 OFFSET ?').bind(MAX_AUDIOS).all()).results) || [];
  if (vieux.length) {
    const ids = vieux.map((r) => r.id);
    await db.batch([
      db.prepare(`DELETE FROM hp_audio_morceaux WHERE audio_id IN (${ids.map(() => '?').join(',')})`).bind(...ids),
      db.prepare(`DELETE FROM hp_audios WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids),
    ]);
  }
  return { id, taille: bytes.length };
}

export async function listerAudiosHerve(db) {
  await initAudioHerve(db);
  const rows = ((await db.prepare(
    'SELECT id, titre, texte, jour, type, taille, maj FROM hp_audios ORDER BY id DESC LIMIT ?'
  ).bind(MAX_AUDIOS).all()).results) || [];
  return rows;
}

export async function lireAudioHerve(db, id) {
  await initAudioHerve(db);
  const meta = await db.prepare(
    'SELECT id, titre, type, taille FROM hp_audios WHERE id = ?').bind(id).first();
  if (!meta) return null;
  const rows = ((await db.prepare(
    'SELECT data FROM hp_audio_morceaux WHERE audio_id = ? ORDER BY idx').bind(id).all()).results) || [];
  const out = new Uint8Array(meta.taille);
  let p = 0;
  for (const r of rows) { const b = deb64(r.data); out.set(b.subarray(0, meta.taille - p), p); p += b.length; }
  if (p < meta.taille) return null;
  return { ...meta, bytes: out };
}

export async function supprimerAudioHerve(db, id) {
  await initAudioHerve(db);
  await db.batch([
    db.prepare('DELETE FROM hp_audio_morceaux WHERE audio_id = ?').bind(id),
    db.prepare('DELETE FROM hp_audios WHERE id = ?').bind(id),
  ]);
}
