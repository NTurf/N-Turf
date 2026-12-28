import { json, initDb, currentUser, noDb } from '../../_auth.js';

// Espace privé du membre : gestion de capital (28/12/2026, demande de Bruno).
// Bonus pour les membres inscrits, invisible pour les autres : chaque membre ne
// lit et n'écrit que sa propre ligne, aucun passe-droit administrateur.
let _pret = false;
async function prep(db) {
  if (_pret) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS gestion_capital (
    user_id INTEGER PRIMARY KEY, capital REAL NOT NULL DEFAULT 200,
    ecart REAL NOT NULL DEFAULT 10, type TEXT NOT NULL DEFAULT 'Jeu simple',
    jeux TEXT NOT NULL DEFAULT '', maj TEXT)`).run();
  _pret = true;
}
const nombre = (v, min, max, defaut) => {
  const n = Number(String(v == null ? '' : v).replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? n : defaut;
};
const TYPES = ['Jeu simple', 'Multi', 'Quinté+', 'Tiercé et Quarté+'];

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await prep(db);
  const moi = await currentUser(db, request);
  if (!moi) return json({ erreur: 'Connecte-toi pour ouvrir ton espace privé.' }, 401);
  const l = await db.prepare('SELECT capital, ecart, type, jeux, maj FROM gestion_capital WHERE user_id = ?').bind(moi.id).first();
  return json({
    pseudo: moi.pseudo,
    capital: l ? l.capital : 200, ecart: l ? l.ecart : 10,
    type: l && TYPES.includes(l.type) ? l.type : 'Jeu simple',
    jeux: l ? l.jeux : '', maj: l ? l.maj : null,
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await prep(db);
  const moi = await currentUser(db, request);
  if (!moi) return json({ erreur: 'Connecte-toi d\'abord.' }, 401);
  let b; try { b = await request.json(); } catch { return json({ erreur: 'Données illisibles.' }, 400); }
  const capital = nombre(b.capital, 1, 1000000, 200);
  const ecart = nombre(b.ecart, 1, 100, 10);
  const type = TYPES.includes(b.type) ? b.type : 'Jeu simple';
  const jeux = String(b.jeux || '').slice(0, 20000);
  await db.prepare(`INSERT INTO gestion_capital (user_id, capital, ecart, type, jeux, maj)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET capital = excluded.capital, ecart = excluded.ecart,
      type = excluded.type, jeux = excluded.jeux, maj = excluded.maj`)
    .bind(moi.id, capital, ecart, type, jeux).run();
  return json({ ok: true });
}
