// Tables du tchat
let pret = false;
export async function initChat(db) {
  if (pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      salon TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      pseudo TEXT NOT NULL,
      modo INTEGER NOT NULL DEFAULT 0,
      texte TEXT NOT NULL,
      cree INTEGER NOT NULL,
      supprime INTEGER NOT NULL DEFAULT 0
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS chat_salon_id ON chat_messages (salon, id)'),
    // messages supprimés d'un salon : lus sans parcourir tout l'historique à chaque rafraîchissement
    db.prepare('CREATE INDEX IF NOT EXISTS chat_salon_sup ON chat_messages (salon, supprime, id)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS chat_signalements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      cree INTEGER NOT NULL,
      traite INTEGER NOT NULL DEFAULT 0,
      UNIQUE (message_id, user_id)
    )`),
  ]);
  // « Répondre » : le message auquel on répond
  try { await db.prepare('ALTER TABLE chat_messages ADD COLUMN reponse_a INTEGER').run(); } catch (e) { /* déjà là */ }
  // Un seul tchat pour les membres : les anciens salons Quinté+ et Course par course rejoignent la discussion (rien n'est effacé)
  await db.prepare("UPDATE chat_messages SET salon = 'general' WHERE salon IN ('quinte', 'cpc')").run();
  pret = true;
}
// Le tchat des membres, et le tchat de l'équipe (invisible des membres ordinaires)
export const SALONS = { general: 'Tchat', equipe: 'Équipe', manager: 'Turf Manager' };
// Salons auxquels ce membre a accès. 20/12/2026 (Bruno) : le salon Turf Manager n'existe que dans le monde Turf Manager
// (ctx = 'manager'), réservé aux joueurs inscrits au jeu ; il n'apparaît jamais dans le tchat des pronostics, et inversement.
export function salonsDe(u, ctx) {
  if (ctx === 'manager') return u && u.tm ? { manager: SALONS.manager } : {};
  return u && u.equipe ? { general: SALONS.general, equipe: SALONS.equipe } : { general: SALONS.general };
}
// Joueur inscrit à Turf Manager (écurie créée et non suspendue), ou administrateur / modérateur
export async function avecTM(db, u) {
  if (!u) return u;
  if (u.role === 'admin' || u.moderateur) { u.tm = true; return u; }
  try { u.tm = !!(await db.prepare('SELECT 1 FROM ec_joueurs WHERE uid = ? AND bloque = 0').bind(u.id).first()); } catch (e) { u.tm = false; }
  return u;
}
// Le membre peut-il agir sur un message de ce salon ?
export async function peutSalon(db, u, salon) {
  if (salon === 'manager') { await avecTM(db, u); return !!salonsDe(u, 'manager').manager; }
  return !!salonsDe(u)[salon];
}
