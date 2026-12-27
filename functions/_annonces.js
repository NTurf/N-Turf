// PETITES ANNONCES des Coulisses des Courses (05/12/2026)
// Tout membre inscrit peut déposer une annonce ; elle n'est visible qu'après validation de l'administrateur (choix de Bruno).
// Lecture libre, sans inscription. Une annonce par pays (France, Suède, Finlande), dans une catégorie.
// Publiée pour 60 jours ; l'auteur peut la prolonger de 60 jours (sans nouvelle validation), la modifier
// (elle repasse alors en validation) ou la retirer. 5 photos au plus, allégées par la page avant l'envoi.
export const CATS = {
  vente: 'Chevaux à vendre', location: 'Chevaux à louer', saillie: 'Saillies', emploi: 'Emploi',
  materiel: 'Matériel', services: 'Services', divers: 'Divers',
};
export const PAYS_A = { FR: 'France', SE: 'Suède', FI: 'Finlande', NO: 'Norvège', DK: 'Danemark', BE: 'Belgique', IT: 'Italie' };
export const MAX_PHOTOS = 5, DUREE = 60;

let _pret = false;
export async function prepAnnonces(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS pa_annonces (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, pays TEXT NOT NULL, cat TEXT NOT NULL,
      titre TEXT NOT NULL, texte TEXT NOT NULL, prix TEXT, region TEXT, contact TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'attente', motif TEXT,
      cree TEXT NOT NULL DEFAULT (datetime('now')), maj TEXT NOT NULL DEFAULT (datetime('now')), publiee TEXT, expire TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS pa_liste ON pa_annonces (statut, pays, cat, expire)'),
    db.prepare('CREATE INDEX IF NOT EXISTS pa_user ON pa_annonces (user_id)'),
    db.prepare('CREATE TABLE IF NOT EXISTS pa_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, annonce_id INTEGER NOT NULL, data TEXT NOT NULL, ordre INTEGER NOT NULL DEFAULT 0)'),
    db.prepare('CREATE INDEX IF NOT EXISTS pa_ph ON pa_photos (annonce_id, ordre)'),
  ]);
  _pret = true;
}
const net = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
// Contrôle d'une annonce envoyée par la page : renvoie { a } (propre) ou { erreur }
export function controlerAnnonce(b) {
  const a = { pays: PAYS_A[String(b.pays || '').toUpperCase()] ? String(b.pays).toUpperCase() : 'FR', cat: CATS[b.cat] ? b.cat : '',
    titre: net(b.titre, 90), texte: net(b.texte, 3000), prix: net(b.prix, 40), region: net(b.region, 80), contact: net(b.contact, 160) };
  if (!a.cat) return { erreur: 'Choisis une catégorie.' };
  if (a.titre.length < 4) return { erreur: 'Donne un titre à ton annonce.' };
  if (a.texte.length < 10) return { erreur: 'Écris quelques lignes pour décrire ton annonce.' };
  if (a.contact.length < 5) return { erreur: 'Indique comment te joindre (téléphone ou e-mail).' };
  return { a };
}
export async function photosDe(db, id) {
  return ((await db.prepare('SELECT id FROM pa_photos WHERE annonce_id = ? ORDER BY ordre, id').bind(id).all()).results || []).map((x) => x.id);
}
export async function nbAttente(db) {
  try { await prepAnnonces(db); return (await db.prepare("SELECT COUNT(*) AS n FROM pa_annonces WHERE statut = 'attente'").first()).n; } catch (e) { return 0; }
}
