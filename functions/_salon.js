// Salon privé « famille » (25/12/2026), décidé avec Bruno :
// - entraîneurs, écuries, éleveurs (fiche d'acteur validée) et propriétaires, en vase communicant :
//   l'entraîneur invite ses propriétaires, le propriétaire invite son entraîneur ; l'invité accepte ou refuse ;
// - journal de la famille lu par tous les membres du salon, fils privés strictement un-à-un ;
// - conversations toujours privées ; photos privées par défaut, publiques seulement au choix du publieur ;
// - fil de vie du cheval : éleveur, propriétaire et entraîneur se relaient, en continuité toute la carrière,
//   contributions datées et signées, chaque étape privée (famille) ou publique (fiche du cheval) ;
// - l'administrateur n'a pas d'accès au contenu des salons dans l'interface (aucun passe-droit ici).

export const ROLES_SALON = { entraineur: 'Entraîneur', ecurie: 'Écurie', eleveur: 'Éleveur', proprietaire: 'Propriétaire', autre: 'Proche de l\'écurie', membre: 'Membre de la famille' };
// Garde-fou (Bruno, 25/12/2026) : personne ne s'auto-déclare entraîneur ou propriétaire.
// Ouvrir un salon exige une fiche pro validée, ou une demande « proprietaire » acceptée par l'administrateur.
// La signature publique d'une étape du fil de vie est ce rôle validé, jamais le rôle d'invitation.
// Types de fiche d'acteur qui ouvrent un salon « pro » (fiche validée par l'administrateur)
export const TYPES_PRO = ['entraineur', 'ecurie', 'eleveur'];

let pret = false;
export async function initSalon(db) {
  if (pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS salon (id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL,
      cree_par INTEGER NOT NULL, cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS salon_membres (salon_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
      role TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'invite', invite_par INTEGER,
      ajoute TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (salon_id, user_id))`),
    db.prepare('CREATE INDEX IF NOT EXISTS salon_membres_user ON salon_membres (user_id, statut)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS salon_journal (id INTEGER PRIMARY KEY AUTOINCREMENT, salon_id INTEGER NOT NULL,
      de INTEGER NOT NULL, texte TEXT NOT NULL, cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare('CREATE INDEX IF NOT EXISTS salon_journal_salon ON salon_journal (salon_id, id)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS salon_prive (id INTEGER PRIMARY KEY AUTOINCREMENT, salon_id INTEGER NOT NULL,
      de INTEGER NOT NULL, a INTEGER NOT NULL, texte TEXT NOT NULL, cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare('CREATE INDEX IF NOT EXISTS salon_prive_salon ON salon_prive (salon_id, de, a, id)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS salon_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cheval_etapes (id INTEGER PRIMARY KEY AUTOINCREMENT, cheval_cle TEXT NOT NULL,
      cheval_nom TEXT NOT NULL, salon_id INTEGER NOT NULL, auteur INTEGER NOT NULL, auteur_role TEXT,
      texte TEXT, photo_id INTEGER, public INTEGER NOT NULL DEFAULT 0, cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare('CREATE INDEX IF NOT EXISTS cheval_etapes_cle ON cheval_etapes (cheval_cle, public, id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS cheval_etapes_salon ON cheval_etapes (salon_id, id)'),
  ]);
  pret = true;
}

// Clé d'un cheval : même cheval, même clé, malgré accents, casse et ponctuation
// (« Idéal du Pommeau » = « IDEAL DU POMMEAU »). C'est elle qui assure la continuité du fil de vie.
export const chevalCle = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().slice(0, 60);

// Mon appartenance à un salon (null si je n'y suis pas) ; statut 'invite' ou 'actif'
export async function appartenance(db, salonId, userId) {
  return db.prepare('SELECT role, statut, invite_par FROM salon_membres WHERE salon_id = ? AND user_id = ?')
    .bind(salonId, userId).first();
}

// Membre actif seulement : c'est la condition pour lire ou écrire quoi que ce soit dans un salon
export async function membreActif(db, salonId, userId) {
  const m = await appartenance(db, salonId, userId);
  return m && m.statut === 'actif' ? m : null;
}
