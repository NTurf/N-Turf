// Cadeau de fin d'année décidé par Bruno le 31/12/2026 : effectif le
// 01/01/2027 à 00 h 01 (heure de Paris), sans annonce avant l'heure.
// 500 neurones à La Balançoire pour les membres déjà inscrits avant l'heure,
// 5 000 fers Turf Manager pour les joueurs déjà inscrits avant l'heure.
// Les nouveaux arrivants après l'heure ne le reçoivent pas. Le registre
// cadeaux_nouvel_an rend l'opération idempotente : un seul crédit par compte.
const HEURE_CADEAU = Date.parse('2027-01-01T00:01:00+01:00');
const LIMITE_INSCRIPTION = '2026-12-31 23:01:00'; // 00 h 01 à Paris, en UTC (created_at)
let _fait = false;

export async function appliquerCadeauNouvelAn(db) {
  if (_fait || Date.now() < HEURE_CADEAU) return false;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS cadeaux_nouvel_an (
      cle TEXT NOT NULL, user_id INTEGER NOT NULL, montant REAL NOT NULL,
      quand TEXT NOT NULL DEFAULT (datetime('now')), applique INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (cle, user_id))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS bj_comptes (user_id INTEGER PRIMARY KEY, capital REAL NOT NULL DEFAULT 0, banque REAL NOT NULL DEFAULT 0,
      dette REAL NOT NULL DEFAULT 0, jour TEXT NOT NULL DEFAULT '', cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS bj_mouv (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, quand TEXT NOT NULL DEFAULT (datetime('now')),
      type TEXT NOT NULL, montant REAL NOT NULL, texte TEXT, pari_id INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_joueurs (uid INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE COLLATE NOCASE, casaque TEXT,
      tresor INTEGER NOT NULL, cree TEXT NOT NULL, calc TEXT, bloque INTEGER NOT NULL DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_mouv (id INTEGER PRIMARY KEY AUTOINCREMENT, uid INTEGER NOT NULL, jour TEXT NOT NULL, type TEXT NOT NULL,
      montant INTEGER NOT NULL, libelle TEXT, cheval INTEGER, cle TEXT UNIQUE)`),
  ]);
  // Si tout est déjà appliqué, ne pas retravailler à chaque visite.
  const reste = await db.prepare(`SELECT
    (SELECT COUNT(*) FROM users WHERE role != 'robot' AND created_at < ?
      AND id NOT IN (SELECT user_id FROM cadeaux_nouvel_an WHERE cle = 'balancoire-2027')) +
    (SELECT COUNT(*) FROM ec_joueurs j JOIN users u ON u.id = j.uid
      WHERE u.role != 'robot' AND u.created_at < ? AND j.cree <= '2026-12-31'
      AND j.uid NOT IN (SELECT user_id FROM cadeaux_nouvel_an WHERE cle = 'turf-manager-2027')) AS n`)
    .bind(LIMITE_INSCRIPTION, LIMITE_INSCRIPTION).first();
  if (!reste || !reste.n) { _fait = true; return false; }
  await db.batch([
    // La Balançoire : 500 neurones de crédit sur le capital de chaque membre déjà inscrit.
    db.prepare(`INSERT OR IGNORE INTO cadeaux_nouvel_an (cle, user_id, montant)
      SELECT 'balancoire-2027', id, 500 FROM users WHERE role != 'robot' AND created_at < ?`).bind(LIMITE_INSCRIPTION),
    db.prepare(`INSERT OR IGNORE INTO bj_comptes (user_id)
      SELECT user_id FROM cadeaux_nouvel_an WHERE cle = 'balancoire-2027' AND applique = 0`),
    db.prepare(`INSERT INTO bj_mouv (user_id, type, montant, texte)
      SELECT user_id, 'cadeau', 500, 'Cadeau de fin d''année N-TURF : 500 neurones offerts. Bonne année !'
      FROM cadeaux_nouvel_an WHERE cle = 'balancoire-2027' AND applique = 0`),
    db.prepare(`UPDATE bj_comptes SET capital = ROUND(capital + 500, 2)
      WHERE user_id IN (SELECT user_id FROM cadeaux_nouvel_an WHERE cle = 'balancoire-2027' AND applique = 0)`),
    db.prepare(`UPDATE cadeaux_nouvel_an SET applique = 1 WHERE cle = 'balancoire-2027' AND applique = 0`),
    // Turf Manager : prime de 5 000 fers sur la trésorerie de chaque joueur déjà inscrit.
    // Les gains, chevaux, écuries et trésoreries existants sont conservés tels quels.
    db.prepare(`INSERT OR IGNORE INTO cadeaux_nouvel_an (cle, user_id, montant)
      SELECT 'turf-manager-2027', j.uid, 5000 FROM ec_joueurs j JOIN users u ON u.id = j.uid
      WHERE u.role != 'robot' AND u.created_at < ? AND j.cree <= '2026-12-31'`).bind(LIMITE_INSCRIPTION),
    db.prepare(`INSERT OR IGNORE INTO ec_mouv (uid, jour, type, montant, libelle, cle)
      SELECT user_id, '2027-01-01', 'cadeau', 5000,
        'Cadeau de fin d''année N-TURF : prime de 5 000 fers offerte. Bonne année !',
        'cadeau-nouvel-an-2027-' || user_id
      FROM cadeaux_nouvel_an WHERE cle = 'turf-manager-2027' AND applique = 0`),
    db.prepare(`UPDATE ec_joueurs SET tresor = tresor + 5000
      WHERE uid IN (SELECT user_id FROM cadeaux_nouvel_an WHERE cle = 'turf-manager-2027' AND applique = 0)`),
    db.prepare(`UPDATE cadeaux_nouvel_an SET applique = 1 WHERE cle = 'turf-manager-2027' AND applique = 0`),
  ]);
  _fait = true;
  return true;
}
