// Carnet privé du cheval (19/12/2026), décidé avec Bruno :
// - un carnet par cheval, ouvert sur demande du propriétaire, de l'éleveur ou de l'entraîneur, vérifié par l'administrateur ;
//   le premier qui le demande devient le « gardien » (il invite, retire, rend public) ;
// - le gardien fait entrer les autres avec un lien d'invitation (WhatsApp, SMS…) ; ils créent un compte N-TURF gratuit ;
// - les photos sont toujours publiques (elles nourrissent la fiche du cheval) ; nouvelles et mots restent privés,
//   sauf si le gardien les rend publics ; la discussion reste toujours privée ; vidéos par lien seulement ;
// - pas d'e-mail : une pastille « nouveau » sur le site.

export const ROLES = { proprietaire: 'Propriétaire', eleveur: 'Éleveur', entraineur: 'Entraîneur', autre: 'Proche de l\'écurie' };
export const GENRES = { nouvelle: 'Nouvelle', avant: 'Mot avant la course', apres: 'Mot après la course', msg: 'Discussion' };
export const MAX_PHOTOS_POST = 4;

let pret = false;
export async function initCarnet(db) {
  if (pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS cn_carnets (id INTEGER PRIMARY KEY AUTOINCREMENT, cheval TEXT NOT NULL, pays TEXT NOT NULL DEFAULT 'FR',
      fam TEXT, gardien_id INTEGER NOT NULL, role TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'attente', message TEXT, cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE INDEX IF NOT EXISTS cn_carnets_cheval ON cn_carnets (cheval, pays)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cn_membres (carnet_id INTEGER NOT NULL, user_id INTEGER NOT NULL, role TEXT NOT NULL, lu INTEGER NOT NULL DEFAULT 0,
      ajoute TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (carnet_id, user_id))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cn_invits (jeton TEXT PRIMARY KEY, carnet_id INTEGER NOT NULL, role TEXT NOT NULL, expire INTEGER NOT NULL,
      cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cn_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, carnet_id INTEGER NOT NULL, user_id INTEGER NOT NULL, genre TEXT NOT NULL,
      texte TEXT, video TEXT, public INTEGER NOT NULL DEFAULT 0, quand TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE INDEX IF NOT EXISTS cn_posts_carnet ON cn_posts (carnet_id, id)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cn_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, carnet_id INTEGER NOT NULL, post_id INTEGER NOT NULL, data TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS cn_photos_carnet ON cn_photos (carnet_id, id)`),
  ]);
  pret = true;
}

export const nomCheval = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, ' ').slice(0, 60);

// Lien de vidéo accepté : YouTube, TikTok, Facebook, Instagram, Vimeo (https seulement)
export function videoOk(u) {
  u = String(u || '').trim(); if (!u) return '';
  try { const x = new URL(u); if (x.protocol !== 'https:') return null;
    return /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|facebook\.com|fb\.watch|instagram\.com|vimeo\.com)$/.test(x.hostname) ? x.href : null; } catch (e) { return null; }
}

export async function membre(db, carnetId, userId) {
  return db.prepare('SELECT role, lu FROM cn_membres WHERE carnet_id = ? AND user_id = ?').bind(carnetId, userId).first();
}

// Nombre de nouveautés non lues pour un membre, carnet par carnet (pastille)
export async function nonLus(db, userId) {
  const L = (await db.prepare(`SELECT c.id, c.cheval, m.lu, (SELECT COUNT(*) FROM cn_posts p WHERE p.carnet_id = c.id AND p.id > m.lu AND p.user_id != ?) AS n
    FROM cn_membres m JOIN cn_carnets c ON c.id = m.carnet_id WHERE m.user_id = ? AND c.statut = 'ouvert' ORDER BY c.cheval`).bind(userId, userId).all()).results || [];
  return L.map((x) => ({ id: x.id, cheval: x.cheval, n: x.n }));
}
