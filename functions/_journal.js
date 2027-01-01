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
  for (const col of ['type TEXT', 'photo INTEGER', 'paye INTEGER NOT NULL DEFAULT 0', 'recap_jour TEXT']) { try { await db.prepare('ALTER TABLE billets ADD COLUMN ' + col).run(); } catch (e) { /* déjà là */ } }
  // 27/12/2026 (Bruno) : récapitulatif quotidien automatique, un seul billet par jour
  try { await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS billets_recap_jour ON billets (recap_jour) WHERE recap_jour IS NOT NULL').run(); } catch (e) { /* déjà là */ }
  await db.prepare('CREATE TABLE IF NOT EXISTS billet_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, billet INTEGER, uid INTEGER NOT NULL, data TEXT NOT NULL, cree TEXT NOT NULL DEFAULT (datetime(\'now\')))').run();
  // 25/12/2026 (Bruno) : les notes du Journal ressortent sur la fiche des chevaux cités (index automatique, voir plus bas)
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS billet_chevaux (billet INTEGER NOT NULL, fam TEXT NOT NULL, nom TEXT NOT NULL, extrait TEXT, PRIMARY KEY (billet, fam, nom))'),
    db.prepare('CREATE INDEX IF NOT EXISTS billet_chevaux_nom ON billet_chevaux (nom, fam)'),
    db.prepare('CREATE TABLE IF NOT EXISTS billet_index (billet INTEGER PRIMARY KEY, signature TEXT NOT NULL)'),
  ]);
  _pret_prepJournal = true;
}

export function slug(t) {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'billet';
}
export const lienBillet = (b) => `/journal/${b.id}-${slug(b.titre)}`;

// Anciennes notes déjà publiées (01/01/2027, Bruno) : les membres n'ont pas
// à lire nos mentions internes, on les retire à l'affichage sans toucher
// au texte enregistré, notes de Bruno comprises.
export function textePropre(html) {
  return String(html || '')
    .replace(/Parcours non lu sur la page publique pour cette sortie\s*:\s*résultat seul, sans compte rendu inventé\./g, "Le compte rendu de son parcours n'est pas encore publié pour cette sortie.")
    .replace(/\s*:\s*résultat seul, sans rien inventer\./g, '.')
    .replace(/\s*:\s*résultat seul pour le moment, il se remplira dès sa parution, sans rien inventer\./g, ', il se remplira dès sa parution.')
    .replace(/\s*:\s*aucun compte rendu inventé\./g, '.');
}

// Extrait en texte simple (pour l'accueil et Google)
export function extrait(html, n = 220) {
  const t = textePropre(html).replace(/<br\s*\/?>/gi, ' ').replace(/<\/(p|div|li|h3|h4)>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t;
}

export async function billetsPublies(db, limite = 200) {
  const r = await db.prepare(`SELECT b.id, b.titre, b.texte, b.publie_le, b.type, b.photo, u.pseudo AS auteur FROM billets b JOIN users u ON u.id = b.auteur_id WHERE b.statut = 'publie' ORDER BY b.publie_le DESC, b.id DESC LIMIT ?`).bind(limite).all();
  return (r.results || []).map((b) => ({ ...b, texte: textePropre(b.texte) }));
}

// Reportages Turf Manager : 500 mots au moins, un par semaine au plus, 10 000 fers à la publication
export const REPORTAGE_MOTS = 500, REPORTAGE_PRIME = 10000, REPORTAGE_PHOTOS = 6;

// ── Notes du Journal sur la fiche du cheval (25/12/2026, Bruno) ─────────────────────────────
// Bruno publie des notes de course avec des repérés, sans écrire cheval par cheval : quand une note
// cite un cheval connu du site (ch_fiches, France), elle apparaît aussi sur sa fiche. Détection
// automatique par nom exact, insensible à la casse et aux accents, sur les mots entiers.
// Garde-fous : un nom d'un seul mot doit faire au moins 5 lettres et ne pas être un mot courant
// (ville, hippodrome…) ; un nom composé doit être assez long. L'index est construit progressivement
// (billets publiés jamais indexés ou modifiés depuis), donc les notes déjà publiées ressortent aussi.
const MOTS_COURANTS = new Set(['PARIS', 'FRANCE', 'COURSE', 'COURSES', 'PRIX', 'JOURNAL', 'NOEL', 'MERCI', 'BRUNO', 'QUINTE',
  'PARTANTS', 'ATTELE', 'MONTE', 'GALOP', 'TROT', 'HIPPODROME', 'VINCENNES', 'DEAUVILLE', 'LONGCHAMP', 'AUTEUIL',
  'ENGHIEN', 'CAGNES', 'BORDEAUX', 'TOULOUSE', 'NANTES', 'MARSEILLE', 'CHANTILLY', 'SAINT', 'CLOUD', 'MAISONS', 'LAFFITTE']);
const normMot = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[’‘]/g, "'");
const motsDe = (s) => normMot(s).split(/[^A-Z0-9']+/).filter(Boolean);
const texteSimple = (html) => String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/(p|div|li|h3|h4)>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/&#0?39;|&apos;/g, "'").replace(/\s+/g, ' ').trim();
const distinctif = (mots) => mots.length > 1
  ? mots.join('').length >= 6 && !mots.every((m) => MOTS_COURANTS.has(m))
  : mots[0].length >= 5 && !MOTS_COURANTS.has(mots[0]);

let _nomsChevaux = null, _nomsQuand = 0;
async function nomsChevaux(db) {
  if (_nomsChevaux && Date.now() - _nomsQuand < 600000) return _nomsChevaux;
  const parPremierMot = new Map();
  try {
    const r = await db.prepare("SELECT nom, fam FROM ch_fiches WHERE pays = 'FR'").all();
    for (const c of r.results || []) {
      const mots = motsDe(c.nom);
      if (!mots.length || !distinctif(mots)) continue;
      if (!parPremierMot.has(mots[0])) parPremierMot.set(mots[0], []);
      parPremierMot.get(mots[0]).push({ nom: c.nom, fam: c.fam, mots });
    }
  } catch (e) { /* ch_fiches pas encore créée : aucun rattachement pour l'instant */ }
  _nomsChevaux = parPremierMot; _nomsQuand = Date.now();
  return parPremierMot;
}

// Chevaux cités dans un billet : [{ nom, fam, extrait }] (extrait autour de la première mention)
export async function chevauxCites(db, billet) {
  const parPremierMot = await nomsChevaux(db);
  const texte = texteSimple((billet.titre || '') + '. ' + (billet.texte || ''));
  const jetons = [];
  for (const m of texte.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu)) jetons.push({ mot: normMot(m[0]).replace(/'+$/, ''), debut: m.index, fin: m.index + m[0].length });
  const trouves = new Map();
  for (let i = 0; i < jetons.length; i++) {
    const candidats = parPremierMot.get(jetons[i].mot);
    if (!candidats) continue;
    for (const c of candidats) {
      const cle = c.fam + '|' + c.nom;
      if (trouves.has(cle) || i + c.mots.length > jetons.length) continue;
      let ok = true;
      for (let k = 0; k < c.mots.length; k++) if (jetons[i + k].mot !== c.mots[k]) { ok = false; break; }
      if (!ok) continue;
      const d = Math.max(0, jetons[i].debut - 110), f = Math.min(texte.length, jetons[i + c.mots.length - 1].fin + 110);
      trouves.set(cle, { nom: c.nom, fam: c.fam, extrait: (d > 0 ? '…' : '') + texte.slice(d, f).trim() + (f < texte.length ? '…' : '') });
    }
  }
  return [...trouves.values()];
}

const signatureBillet = (b) => [b.modifie || b.publie_le || b.cree || '', (b.titre || '').length, (b.texte || '').length].join('|');

export async function indexerBillet(db, billet) {
  const cites = await chevauxCites(db, billet);
  const stmts = [db.prepare('DELETE FROM billet_chevaux WHERE billet = ?').bind(billet.id)];
  for (const c of cites) stmts.push(db.prepare('INSERT OR IGNORE INTO billet_chevaux (billet, fam, nom, extrait) VALUES (?, ?, ?, ?)').bind(billet.id, c.fam, c.nom, c.extrait));
  stmts.push(db.prepare('INSERT INTO billet_index (billet, signature) VALUES (?, ?) ON CONFLICT(billet) DO UPDATE SET signature = excluded.signature').bind(billet.id, signatureBillet(billet)));
  await db.batch(stmts);
  return cites.length;
}

// Rattrapage borné : indexe les billets publiés jamais indexés ou modifiés depuis (les plus récents d'abord)
export async function indexerEnAttente(db, limite = 25) {
  try {
    const r = await db.prepare(`SELECT b.id, b.titre, b.texte, b.cree, b.modifie, b.publie_le, i.signature AS sig
      FROM billets b LEFT JOIN billet_index i ON i.billet = b.id
      WHERE b.statut = 'publie' ORDER BY b.publie_le DESC, b.id DESC LIMIT 300`).all();
    let faits = 0;
    for (const b of r.results || []) {
      if (faits >= limite) break;
      if (b.sig === signatureBillet(b)) continue;
      await indexerBillet(db, b); faits++;
    }
    return faits;
  } catch (e) { return 0; }
}

// Les notes publiées qui citent ce cheval, de la plus récente à la plus ancienne
export async function notesDuCheval(db, nom, fam) {
  await prepJournal(db);
  await indexerEnAttente(db);
  const q = fam
    ? db.prepare(`SELECT b.id, b.titre, b.publie_le, u.pseudo AS auteur, c.extrait FROM billet_chevaux c
        JOIN billets b ON b.id = c.billet JOIN users u ON u.id = b.auteur_id
        WHERE c.nom = ? AND c.fam = ? AND b.statut = 'publie' ORDER BY b.publie_le DESC, b.id DESC LIMIT 30`).bind(nom, fam)
    : db.prepare(`SELECT b.id, b.titre, b.publie_le, u.pseudo AS auteur, c.extrait FROM billet_chevaux c
        JOIN billets b ON b.id = c.billet JOIN users u ON u.id = b.auteur_id
        WHERE c.nom = ? AND b.statut = 'publie' ORDER BY b.publie_le DESC, b.id DESC LIMIT 30`).bind(nom);
  const r = await q.all();
  return (r.results || []).map((b) => ({ titre: b.titre, auteur: b.auteur, publie_le: b.publie_le, extrait: b.extrait, lien: lienBillet(b) }));
}
