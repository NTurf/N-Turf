// Coulisses des Courses : fiches des éleveurs, entraîneurs et écuries de propriétaires.
// Un membre fait une demande, l'administrateur l'accepte, le pro gère ensuite lui-même sa fiche.
// L'administrateur ne valide pas chaque modification, mais il est averti de chaque mise à jour.
export const TYPES = { eleveur: 'Éleveur', entraineur: 'Entraîneur', jockey: 'Jockey / driver', ecurie: 'Écurie de propriétaires', hippodrome: 'Hippodrome (société des courses)', ecole: 'École / centre de formation', metier: 'Métier du cheval' };
// Les métiers autour du cheval (19/12/2026), dans tous les pays des Coulisses des Courses
export const METIERS = { photographe: 'Photographe / vidéaste', marechal: 'Maréchal-ferrant', veterinaire: 'Vétérinaire équin', soins: 'Ostéopathe, dentiste, soins du cheval', transport: 'Transporteur de chevaux', sellier: 'Sellier / équipementier', preentrainement: 'Pré-entraînement / débourrage', agent: 'Agent de jockeys / courtier' };
export const PAYS_PRO = ['FR', 'BE', 'DE', 'NL', 'SE', 'FI', 'NO', 'DK', 'HK', 'IT'];
export const CHAMPS = { nom: 120, sousTitre: 120, lieu: 160, presentation: 4000, mot: 2000, vedette: 120, vedetteTexte: 600, chevaux: 3000, annonces: 3000, contact: 300, lien: 300, hippo: 40, horaires: 600, restauration: 600 };

// Journées annoncées par le dirigeant d'un hippodrome (26/12/2026) : date, titre, photo.
// journees = validées par Bruno, publiques ; journeeAttente = en attente, jamais publiques.
export function journeesPropres(L) {
  if (!Array.isArray(L)) return [];
  return L.filter((j) => j && /^\d{4}-\d{2}-\d{2}$/.test(String(j.date || '')) && String(j.titre || '').trim().length >= 3)
    .map((j) => ({ date: j.date, titre: String(j.titre).replace(/\s+/g, ' ').trim().slice(0, 120), photo: parseInt(j.photo, 10) || null }))
    .sort((a, b) => a.date < b.date ? -1 : 1).slice(0, 24);
}
// Photos : 12 pour une fiche tenue par le pro ; 40 quand N-TURF met la fiche en forme à partir de ce que le pro envoie
export const MAX_PHOTOS = 12;
export const MAX_PHOTOS_NTURF = 40;

let pret = false;
export async function initActeurs(db) {
  if (pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS acteurs_demandes (id INTEGER PRIMARY KEY AUTOINCREMENT, quand TEXT NOT NULL DEFAULT (datetime('now')),
      user_id INTEGER NOT NULL, type TEXT NOT NULL, nom TEXT NOT NULL, verif TEXT, message TEXT, statut TEXT NOT NULL DEFAULT 'attente', traite TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS acteurs_fiches (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, type TEXT NOT NULL, data TEXT NOT NULL,
      visible INTEGER NOT NULL DEFAULT 0, masque INTEGER NOT NULL DEFAULT 0, cree TEXT NOT NULL DEFAULT (datetime('now')), maj TEXT, maj_vue INTEGER NOT NULL DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS acteurs_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, fiche_id INTEGER NOT NULL, data TEXT NOT NULL, ordre INTEGER NOT NULL DEFAULT 0)`),
  ]);
  // 14/12/2026 : Espace pro — invitations personnelles envoyées par l'administrateur
  await db.prepare(`CREATE TABLE IF NOT EXISTS acteurs_invitations (jeton TEXT PRIMARY KEY, fiche_id INTEGER, type TEXT, nom TEXT,
    cree TEXT NOT NULL DEFAULT (datetime('now')), utilise TEXT)`).run();
  try { await db.prepare('ALTER TABLE acteurs_demandes ADD COLUMN fiche_id INTEGER').run(); } catch (e) { /* déjà là */ }
  // l'hippodrome visé par une demande de société des courses
  try { await db.prepare('ALTER TABLE acteurs_demandes ADD COLUMN hippo TEXT').run(); } catch (e) { /* déjà là */ }
  // 25/12/2026 : qui demande ? Pseudo et e-mail figés au moment de la demande (le compte peut
  // changer de pseudo ou disparaître), et d'où vient la demande (Espace pro, compte, salon).
  for (const col of ['demandeur_pseudo TEXT', 'demandeur_email TEXT', 'origine TEXT']) {
    try { await db.prepare('ALTER TABLE acteurs_demandes ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ }
  }
  // 26/12/2026 : photos de photographe — nom du cheval obligatoire, double affichage
  // (sa page + fiche du cheval) après validation par Bruno (ordre >= 900 = en attente).
  for (const col of ['cheval TEXT', 'cheval_fam TEXT']) {
    try { await db.prepare('ALTER TABLE acteurs_photos ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ }
  }
  // 26/12/2026 : photos des passionnés (personne lambda à l'hippodrome) — cheval obligatoire,
  // petit texte, crédit au nom de l'auteur, validation par Bruno avant publication.
  await db.prepare(`CREATE TABLE IF NOT EXISTS photos_chevaux_membres (id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, auteur TEXT NOT NULL, cheval TEXT NOT NULL, cheval_fam TEXT,
    texte TEXT, data TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'attente',
    cree TEXT NOT NULL DEFAULT (datetime('now')))`).run();
  // 26/12/2026 : commentaires des membres sous les photos et sur la page du photographe
  await db.prepare(`CREATE TABLE IF NOT EXISTS commentaires_photos (id INTEGER PRIMARY KEY AUTOINCREMENT,
    cible_type TEXT NOT NULL, cible_id INTEGER NOT NULL, user_id INTEGER NOT NULL, auteur TEXT NOT NULL,
    texte TEXT NOT NULL, supprime INTEGER NOT NULL DEFAULT 0,
    cree TEXT NOT NULL DEFAULT (datetime('now')))`).run();
  pret = true;
}

// Ne garde que les champs connus, coupés à leur longueur maximale
export function nettoyer(d) {
  const o = {};
  for (const [k, max] of Object.entries(CHAMPS)) o[k] = String((d && d[k]) || '').replace(/\r/g, '').trim().slice(0, max);
  if (o.lien && !/^https?:\/\//i.test(o.lien)) o.lien = 'https://' + o.lien.replace(/^\/+/, '');
  if (o.lien && !/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(o.lien)) o.lien = '';
  o.tableau = tableauPropre(d && d.tableau);
  return o;
}

// Tableau des chevaux (collé depuis Excel) : { cols: [...], rows: [[...], ...] }, au plus 12 colonnes et 600 lignes
export function tableauPropre(t) {
  if (typeof t === 'string') { try { t = JSON.parse(t); } catch (e) { t = null; } }
  if (!t || !Array.isArray(t.cols) || !Array.isArray(t.rows)) return null;
  const cel = (x) => String(x == null ? '' : x).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  const cols = t.cols.slice(0, 12).map(cel);
  if (!cols.some(Boolean)) return null;
  const rows = t.rows.slice(0, 600).map((r) => (Array.isArray(r) ? r : []).slice(0, cols.length).map(cel)).filter((r) => r.some(Boolean));
  return rows.length ? { cols, rows } : null;
}

// Lien annuaire : liste d'identifiants (les fiches créées par l'Espace pro le stockaient en texte seul,
// ce qui plantait l'affichage public qui attend une liste — bug fiche A. Foulon, 25/12/2026)
export function annuaireListe(v) {
  const L = Array.isArray(v) ? v : (v ? [v] : []);
  return [...new Set(L.map((x) => String(x || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)).filter(Boolean))];
}
// Nom comparable (accents, casse, ponctuation ignorés) pour repérer les fiches en double
export const nomComparable = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Fiches existantes portant le même nom et le même type (doublons à éviter / à nettoyer)
export async function fichesDoublons(db, type, nom, saufId) {
  const cible = nomComparable(nom); if (!cible) return [];
  const r = await db.prepare('SELECT id, type, data, visible, masque FROM acteurs_fiches WHERE type = ?').bind(type).all();
  return (r.results || []).filter((f) => f.id !== saufId).map((f) => { try { return { ...f, nom: JSON.parse(f.data).nom || '' }; } catch (e) { return { ...f, nom: '' }; } })
    .filter((f) => nomComparable(f.nom) === cible);
}

// Fiches proches d'une demande : même nom, ou même nom de famille avec initiale compatible
// (« Arnaud Foulon » demandé alors que « A. FOULON » existe déjà : ce n'est pas un doublon
// strict, mais Bruno doit le voir avant d'accepter). Même type uniquement.
export async function fichesProches(db, type, nom, saufId) {
  const cible = nomComparable(nom); if (!cible) return [];
  const mots = cible.split(' '), famille = mots[mots.length - 1], initiale = mots[0][0];
  const r = await db.prepare(`SELECT f.id, f.type, f.data, f.visible, f.masque, f.user_id, us.pseudo
    FROM acteurs_fiches f LEFT JOIN users us ON us.id = f.user_id WHERE f.type = ?`).bind(type).all();
  return (r.results || []).filter((f) => f.id !== saufId).map((f) => {
    let n = ''; try { n = JSON.parse(f.data).nom || ''; } catch (e) { /* */ }
    return { id: f.id, nom: n, visible: !!f.visible, masque: !!f.masque, user_id: f.user_id, pseudo: f.pseudo || null };
  }).filter((f) => {
    const c = nomComparable(f.nom); if (!c) return false;
    if (c === cible) return true;
    const m = c.split(' ');
    return m[m.length - 1] === famille && m[0][0] === initiale;
  });
}

export async function ficheDe(db, userId) {
  return await db.prepare('SELECT * FROM acteurs_fiches WHERE user_id = ?').bind(userId).first();
}

// Photos publiques d'une fiche : celles mises en ligne par N-TURF avant que le pro reprenne la main (chemins), puis les siennes
export async function photosPubliques(db, f) {
  const d = typeof f.data === 'string' ? JSON.parse(f.data) : (f.data || {});
  return [...(Array.isArray(d.photosFixes) ? d.photosFixes : []), ...(await photosDe(db, f.id))];
}

// Retrouver un membre par pseudo ou e-mail, sans tenir compte des accents, majuscules et espaces (« Benoit xiv » = « Benoît XIV »)
const simple = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, '');
export async function membreParNom(db, qui) {
  const q = simple(qui); if (!q) return null;
  const r = await db.prepare('SELECT id, pseudo, email FROM users').all();
  return (r.results || []).find((u) => simple(u.pseudo) === q || simple(u.email) === q) || null;
}

// Légendes des photos de photographe validées : le nom du cheval, sous chaque photo de sa page
export async function legendesCheval(db, ficheId) {
  try {
    const r = await db.prepare('SELECT id, cheval FROM acteurs_photos WHERE fiche_id = ? AND ordre < 850 AND cheval IS NOT NULL').bind(ficheId).all();
    const o = {}; for (const p of r.results || []) o[p.id] = '🐎 ' + p.cheval;
    return o;
  } catch (e) { return {}; }
}

export async function photosDe(db, ficheId) {
  const r = await db.prepare('SELECT id FROM acteurs_photos WHERE fiche_id = ? AND ordre < 850 ORDER BY ordre, id').bind(ficheId).all(); // >= 850 : photo d'une journée annoncée, pas dans la galerie
  return (r.results || []).map((p) => p.id);
}

// Pour l'administrateur : demandes en attente et fiches mises à jour depuis sa dernière visite
export async function compteurs(db) {
  try {
    await initActeurs(db);
    const a = await db.prepare("SELECT COUNT(*) AS n FROM acteurs_demandes WHERE statut = 'attente'").first();
    const b = await db.prepare('SELECT COUNT(*) AS n FROM acteurs_fiches WHERE maj_vue = 0').first();
    return { demandes: a ? a.n : 0, majs: b ? b.n : 0 };
  } catch (e) { return { demandes: 0, majs: 0 }; }
}
