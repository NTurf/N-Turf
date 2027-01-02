// Outils communs : base de données, mots de passe, sessions
const enc = new TextEncoder();

export function json(data, status = 200, headers = {}) {
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  for (const [k, v] of Object.entries(headers)) {
    if (Array.isArray(v)) v.forEach((x) => h.append(k, x));
    else h.set(k, v);
  }
  return new Response(JSON.stringify(data), { status, headers: h });
}

let ready = false;
export async function initDb(db) {
  if (ready) return;
  // 02/01/2027 (Bruno : pages longues à afficher) : marqueur en base, sinon chaque
  // nouvelle instance rejouait créations + colonnes avant la moindre réponse.
  try {
    if (await db.prepare("SELECT 1 FROM contenu WHERE cle = 'prep_auth_v1'").first()) { ready = true; return; }
  } catch (e) { /* première fois : on prépare ci-dessous */ }
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pseudo TEXT NOT NULL,
      pseudo_lc TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      pass_hash TEXT NOT NULL,
      pass_salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'membre',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login TEXT
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS contenu (
      cle TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      maj TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
  ]);
  // colonnes ajoutées après coup : droits donnés par l'administrateur
  for (const col of ['moderateur INTEGER NOT NULL DEFAULT 0', 'publier INTEGER NOT NULL DEFAULT 0', 'banni INTEGER NOT NULL DEFAULT 0', 'hippo INTEGER NOT NULL DEFAULT 0', 'vu INTEGER', 'redacteur INTEGER NOT NULL DEFAULT 0', 'equipe INTEGER NOT NULL DEFAULT 0', 'fanny INTEGER NOT NULL DEFAULT 0']) {
    try { await db.prepare('ALTER TABLE users ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ }
  }
  try { await db.prepare("INSERT OR IGNORE INTO contenu (cle, data) VALUES ('prep_auth_v1', '1')").run(); } catch (e) {}
  ready = true;
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));

export async function hashPassword(password, saltHex) {
  const salt = saltHex ? unhex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return { hash: hex(bits), salt: hex(salt) };
}

// 30/12/2026 (Bruno) : rien que pour le compte brunoturfiste, pseudo affiché « Sulky »
// (tout le monde le prenait pour Bruno). Nom de connexion, mot de passe et historique inchangés,
// changement de pseudo toujours fermé aux autres membres.
export function pseudoAffiche(pseudo) {
  return String(pseudo || '').trim().toLowerCase() === 'brunoturfiste' ? 'Sulky' : pseudo;
}

export function sameText(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const DAYS = 30;

export async function createSession(db, userId) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = Date.now() + DAYS * 86400000;
  await db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, expires).run();
  // Session commune à n-turf.net et à ses sous-domaines (Racing Life, Paddock).
  // L'ancien cookie propre à l'adresse visitée est effacé : sinon le navigateur
  // envoie deux cookies « session » et l'ancien, périmé, masquait le nouveau.
  return [
    'session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
    `session=${token}; Domain=.n-turf.net; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}`,
  ];
}

function readTokens(request) {
  // Le navigateur peut envoyer plusieurs cookies « session » (ancien propre à
  // l'adresse + cookie commun au domaine) : on les essaie tous, dans l'ordre.
  return [...(request.headers.get('cookie') || '').matchAll(/(?:^|;\s*)session=([0-9a-f]{64})/g)].map((m) => m[1]);
}

export async function currentUser(db, request) {
  let row = null;
  for (const token of readTokens(request)) {
    row = await db.prepare(
      `SELECT u.id, u.pseudo, u.role, u.moderateur, u.publier, u.banni, u.hippo, u.vu, u.redacteur, u.equipe, u.fanny, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
    ).bind(await sha256(token)).first();
    if (row && row.expires_at >= Date.now() && !row.banni) break;
    row = null;
  }
  if (!row) return null;
  // présence : « vu » mis à jour au plus une fois par minute
  if (!row.vu || Date.now() - row.vu > 60000) { try { await db.prepare('UPDATE users SET vu = ? WHERE id = ?').bind(Date.now(), row.id).run(); } catch (e) {} }
  const admin = row.role === 'admin';
  return { id: row.id, pseudo: row.pseudo, pseudoAffiche: pseudoAffiche(row.pseudo), role: row.role, moderateur: admin || !!row.moderateur, publier: admin || !!row.publier, hippo: admin || !!row.publier || !!row.hippo, redacteur: admin || !!row.redacteur,
    // Repérés de Fanny : droit limité à sa seule page de publication
    fanny: admin || !!row.publier || !!row.fanny,
    // tchat de l'équipe : administrateur, modérateurs et personnes autorisées par l'administrateur
    equipe: admin || !!row.moderateur || !!row.equipe };
}

export async function endSession(db, request) {
  for (const token of readTokens(request)) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  }
  return [
    'session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
    'session=; Domain=.n-turf.net; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
  ];
}

export function noDb() {
  return json({ erreur: "Le service d'inscription n'est pas encore branché." }, 503);
}

export async function lireContenu(db, cle) {
  const r = await db.prepare('SELECT data, maj FROM contenu WHERE cle = ?').bind(cle).first();
  return r ? { ...JSON.parse(r.data), maj: r.maj } : null;
}

export async function ecrireContenu(db, cle, data) {
  await db.prepare(`INSERT INTO contenu (cle, data, maj) VALUES (?, ?, datetime('now'))
    ON CONFLICT(cle) DO UPDATE SET data = excluded.data, maj = excluded.maj`).bind(cle, JSON.stringify(data)).run();
  // Le bandeau défilant se recalcule tout de suite après une publication
  try { await db.prepare("DELETE FROM pmu_cache WHERE cle = 'bandeau'").run(); } catch (e) {}
}

// Peut publier dans l'Administration : l'administrateur, ou un membre qu'il a autorisé
export function peutPublier(u) { return !!(u && (u.role === 'admin' || u.publier)); }

// Peut publier les pages de Pronos Hippodrome (droit limité donné à Hippodrome)
export function peutHippo(u) { return !!(u && (peutPublier(u) || u.hippo)); }

// Peut publier les Repérés de Fanny (droit limité donné à Fanny)
export function peutFanny(u) { return !!(u && (peutPublier(u) || u.fanny)); }
