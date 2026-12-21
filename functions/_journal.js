// Le Journal N-TURF : billets écrits par les rédacteurs autorisés, publiés après validation de l'administrateur
let _pret_prepJournal = false;
export async function prepJournal(db) {
  if (_pret_prepJournal) return; // une seule fois par instance (évite de relire la base à chaque requête)
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS billets (
      id INTEGER PRIMARY KEY AUTOINCREMENT, titre TEXT NOT NULL, texte TEXT NOT NULL,
      auteur_id INTEGER NOT NULL, statut TEXT NOT NULL DEFAULT 'attente',
      cree TEXT NOT NULL DEFAULT (datetime('now')), modifie TEXT, publie_le TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS billets_statut ON billets (statut, publie_le)'),
  ]);
  // 21/12/2026 (Bruno) : les reportages des joueurs de Turf Manager paraissent aussi dans le Journal (type 'reportage'),
  // payés 10 000 fers à l'auteur quand l'administrateur les publie ; photo d'illustration pour l'accueil
  for (const col of ['type TEXT', 'photo INTEGER', 'paye INTEGER NOT NULL DEFAULT 0']) { try { await db.prepare('ALTER TABLE billets ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ } }
  await db.prepare('CREATE TABLE IF NOT EXISTS billet_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, billet INTEGER, uid INTEGER NOT NULL, data TEXT NOT NULL, cree TEXT NOT NULL DEFAULT (datetime(\'now\')))').run();
  _pret_prepJournal = true;
}

export function slug(t) {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'billet';
}
export const lienBillet = (b) => `/journal/${b.id}-${slug(b.titre)}`;

// Extrait en texte simple (pour l'accueil et Google)
export function extrait(html, n = 220) {
  const t = String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/(p|div|li|h3|h4)>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t;
}

export async function billetsPublies(db, limite = 200) {
  const r = await db.prepare(`SELECT b.id, b.titre, b.texte, b.publie_le, b.type, b.photo, u.pseudo AS auteur FROM billets b JOIN users u ON u.id = b.auteur_id WHERE b.statut = 'publie' ORDER BY b.publie_le DESC, b.id DESC LIMIT ?`).bind(limite).all();
  return r.results || [];
}

// Reportages Turf Manager : 500 mots au moins, un par semaine au plus, 10 000 fers à la publication
export const REPORTAGE_MOTS = 500, REPORTAGE_PRIME = 10000, REPORTAGE_PHOTOS = 6;
