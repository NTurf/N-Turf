// Commentaires Racing Life seulement (28/12/2026, Bruno) : commenter la course de ses chevaux,
// ses montes et ses chevaux sélectionnés dans le concours Racing Life. Rien sur les pronostics. Commentaire court (5 mots minimum, 500 caractères
// au plus), en attente de validation par Bruno, puis visible par tous. Prime en fers
// en compensation : 50 fers après validation, un seul commentaire payé par joueur et
// par cible (course d'un cheval ou sélection), jamais payé deux fois (clé unique).
import { jourParis } from './_acces.js';
import { mouv, mots } from './_ecurie.js';
import { ficheVerrouillee, synchroniserFiche, effacerFiche, validerFiche, refuserFiche, retrouverFiche, retrouverFicheConcours } from './_fiche_unique.js';

export const COM_PRIME = 50;
export const COM_MOTS = 5;
export const COM_MAX = 500;

let _pret = false;
export async function prepCommentairesTM(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS ec_commentaires (
      id INTEGER PRIMARY KEY AUTOINCREMENT, cible TEXT NOT NULL, libelle TEXT NOT NULL,
      uid INTEGER NOT NULL, auteur TEXT NOT NULL, ecurie TEXT, texte TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'attente', paye INTEGER NOT NULL DEFAULT 0,
      cree TEXT NOT NULL DEFAULT (datetime('now')), valide TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_commentaires_cible ON ec_commentaires (cible, statut, id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ec_commentaires_uid ON ec_commentaires (uid, cible)'),
    // un seul commentaire vivant par joueur et par cible : on corrige le sien, on n'empile pas
    db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS ec_commentaires_un ON ec_commentaires (uid, cible) WHERE statut <> 'refuse'"),
  ]);
  _pret = true;
}

// Cibles acceptées, rien d'autre (pas de cible inventée pour multiplier les primes) :
// - course-cheval:Trot|NOM|AAAA-MM-JJ|R|C  (la course d'un de ses chevaux, propriétaire seulement)
// - concours-tm:AAAA-MM-JJ               (ses chevaux sélectionnés dans le concours Racing Life)
// - un-par-course:AAAA-MM-JJ            (ancien : sélection du jour entière, lecture seulement)
// - un-par-course-cheval:AAAA-MM-JJ|C|N|NOM (un cheval précis d'« Un cheval par course », hier compris)
// - monte:AAAA-MM-JJ|R|C                 (le cheval qu'il a choisi en monte)
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
export function cibleValide(cible) {
  cible = String(cible || '').trim().slice(0, 160);
  let m = cible.match(/^course-cheval:(Trot|Galop)\|([^|]{2,60})\|(\d{4}-\d{2}-\d{2})\|(\d{1,2})\|(\d{1,2})$/);
  if (m) return { cible: `course-cheval:${m[1]}|${m[2].toUpperCase()}|${m[3]}|${+m[4]}|${+m[5]}`,
    type: 'course-cheval', fam: m[1], nom: m[2].toUpperCase(), jour: m[3], r: +m[4], c: +m[5] };
  m = cible.match(/^concours-tm:(\d{4}-\d{2}-\d{2})$/);
  if (m) return { cible: `concours-tm:${m[1]}`, type: 'concours-tm', jour: m[1] };
  m = cible.match(/^un-par-course:(\d{4}-\d{2}-\d{2})$/);
  if (m) return { cible: `un-par-course:${m[1]}`, type: 'un-par-course', jour: m[1] };
  m = cible.match(/^un-par-course-cheval:(\d{4}-\d{2}-\d{2})\|(\d{1,2})\|(\d{1,2})\|([^|]{2,60})$/);
  if (m) return { cible: `un-par-course-cheval:${m[1]}|${+m[2]}|${+m[3]}|${m[4].toUpperCase()}`,
    type: 'un-par-course-cheval', jour: m[1], course: +m[2], cheval: +m[3], nom: m[4].toUpperCase() };
  m = cible.match(/^monte:(\d{4}-\d{2}-\d{2})\|(\d{1,2})\|(\d{1,2})$/);
  if (m) return { cible: `monte:${m[1]}|${+m[2]}|${+m[3]}`, type: 'monte', jour: m[1], r: +m[2], c: +m[3] };
  return null;
}
// Fiche unique : même cheval, même course, une seule fiche à remplir.
function entreeFiche(v) {
  if (!v) return null;
  if (v.type === 'course-cheval') return { jour: v.jour, reunion: v.r, course: v.c, nom: v.nom, fam: v.fam };
  if (v.type === 'monte') return { jour: v.jour, reunion: v.r, course: v.c };
  if (v.type === 'un-par-course-cheval') return { jour: v.jour, reunion: 1, course: v.course, nom: v.nom, num: v.cheval, unParCourse: true };
  return null;
}
async function nomMonte(db, uid, v) {
  if (!v || v.type !== 'monte') return null;
  try {
    const m = await db.prepare("SELECT cheval, fam, num FROM ec_montes WHERE uid = ? AND jour = ? AND reunion = ? AND course = ? AND statut <> 'annule'")
      .bind(uid, v.jour, v.r, v.c).first();
    return m ? { jour: v.jour, reunion: v.r, course: v.c, nom: m.cheval, fam: m.fam, num: m.num } : null;
  } catch (e) { return null; }
}
function jourOk(jour) {
  if (!JOUR.test(jour)) return false;
  // aujourd'hui et demain toujours acceptés (règle du site), passé récent pour commenter après la course
  return jour >= jourParis(-60) && jour <= jourParis(1);
}
const propre = (x, u) => ({
  id: x.id, cible: x.cible, auteur: x.auteur, ecurie: x.ecurie, texte: x.texte,
  statut: x.statut, paye: !!x.paye, cree: x.cree, moi: !!(u && u.id === x.uid),
  peutSupprimer: !!(u && (u.role === 'admin' || u.moderateur || u.id === x.uid)),
});

// Lecture : les validés pour tout le monde ; l'auteur voit aussi le sien en attente ou refusé.
export async function commentairesTM(db, cibles, u) {
  await prepCommentairesTM(db);
  const valides = [...new Map((cibles || []).map((c) => { const v = cibleValide(c); return v ? [v.cible, v] : null; }).filter(Boolean)).values()].slice(0, 80);
  const liste = valides.map((v) => v.cible);
  if (!liste.length) return [];
  if (u) {
    for (const v of valides) {
      try {
        if (v.type === 'concours-tm') await retrouverFicheConcours(db, u.id, v.jour);
        else {
          const entree = v.type === 'monte' ? await nomMonte(db, u.id, v) : entreeFiche(v);
          if (entree && entree.nom) await retrouverFiche(db, u.id, entree);
        }
      } catch (e) { /* lecture des commentaires inchangée */ }
    }
  }
  const q = liste.map(() => '?').join(',');
  // 01/01/2027 (Bruno) : un commentaire écrit ne doit pas disparaître si la réunion
  // ou le numéro de course a été corrigé après coup. Pour la course d'un cheval,
  // on retrouve aussi la même discipline, le même cheval et le même jour.
  const courses = valides.filter((v) => v.type === 'course-cheval');
  const motifs = courses.map(() => 'cible LIKE ?');
  const r = await db.prepare(`SELECT * FROM ec_commentaires WHERE (cible IN (${q})${motifs.length ? ` OR ${motifs.join(' OR ')}` : ''})
    AND (statut = 'valide' OR (? IS NOT NULL AND uid = ?)) ORDER BY cree ASC, id ASC LIMIT 800`)
    .bind(...liste, ...courses.map((v) => `course-cheval:${v.fam}|${v.nom}|${v.jour}|%`), u ? u.id : null, u ? u.id : null).all();
  return (r.results || []).map((x) => propre(x, u));
}

export async function ecrireCommentaireTM(db, u, { cible, libelle, texte }) {
  await prepCommentairesTM(db);
  const v = cibleValide(cible);
  if (!v || !jourOk(v.jour)) return { erreur: 'Commentaire impossible ici : les commentaires sont réservés à Racing Life.' };
  texte = String(texte || '').replace(/\s+/g, ' ').trim().slice(0, COM_MAX);
  if (mots(texte) < COM_MOTS) return { erreur: `Ton commentaire doit faire au moins ${COM_MOTS} mots (il en fait ${mots(texte)}).` };
  if ((texte.match(/https?:\/\//gi) || []).length > 1) return { erreur: 'Un seul lien par commentaire, merci.' };
  // la prime est en fers Racing Life : il faut une écurie pour la recevoir
  const j = await db.prepare('SELECT nom, bloque FROM ec_joueurs WHERE uid = ?').bind(u.id).first();
  if (!j) return { erreur: 'Crée d\'abord ton écurie Racing Life : la prime du commentaire est versée en fers, sur ton compte du jeu.' };
  if (j.bloque) return { erreur: 'Écurie suspendue. Contacte N-TURF.' };
  if (v.type === 'course-cheval') {
    // seulement la course d'un de ses chevaux, courue depuis son achat (comme le compte rendu)
    const c = await db.prepare(`SELECT c.id, c.achete FROM ec_parts p JOIN ec_chevaux c ON c.id = p.cheval
      WHERE p.uid = ? AND c.fam = ? AND c.nom = ?`).bind(u.id, v.fam, v.nom).first();
    if (!c) return { erreur: 'Ce cheval n\'est pas dans ton écurie : tu peux commenter la course de tes chevaux, tes montes et tes chevaux du concours Racing Life.' };
    let x = null;
    try { x = await db.prepare('SELECT 1 FROM an_partants WHERE cheval = ? AND jour = ? AND reunion = ? AND course = ? AND place IS NOT NULL AND jour >= substr(?, 1, 10)')
      .bind(v.nom, v.jour, v.r, v.c, c.achete).first(); } catch (e) { /* partants pas encore lus */ }
    if (!x) {
      // 01/01/2027 (Bruno, galopeurs) : même cheval le même jour, réunion ou
      // numéro de course corrigé après coup, ou achat enregistré avec l'heure
      // le jour de la course : le commentaire doit s'enregistrer, pas se perdre.
      try { x = await db.prepare('SELECT 1 FROM an_partants WHERE UPPER(cheval) = ? AND jour = ? AND place IS NOT NULL AND jour >= substr(?, 1, 10)')
        .bind(v.nom, v.jour, c.achete).first(); } catch (e) { /* partants pas encore lus */ }
    }
    if (!x) return { erreur: 'Course introuvable, ou pas encore courue depuis ton achat.' };
  }
  if (v.type === 'concours-tm') {
    let x = null;
    try { x = await db.prepare('SELECT 1 FROM concours_pronos_tm WHERE user_id = ? AND date = ?').bind(u.id, v.jour).first(); } catch (e) {}
    if (!x) return { erreur: 'Valide d\'abord tes chevaux dans le concours Racing Life, puis commente ta sélection.' };
  }
  if (v.type === 'un-par-course') {
    return { erreur: 'Choisis d\'abord le cheval précis à commenter, en touchant son nom, puis écris ton commentaire.' };
  }
  if (v.type === 'un-par-course-cheval') {
    let x = null;
    try { x = await db.prepare("SELECT nom FROM ec_cdj WHERE uid = ? AND jeu = 'course' AND jour = ? AND course = ? AND cheval = ?")
      .bind(u.id, v.jour, v.course, v.cheval).first(); } catch (e) {}
    if (!x || String(x.nom || '').toUpperCase() !== v.nom)
      return { erreur: 'Ce cheval ne fait pas partie de ta sélection « Un cheval par course » de ce jour-là : touche le bon cheval dans la liste, puis commente.' };
  }
  if (v.type === 'monte') {
    let x = null;
    try { x = await db.prepare("SELECT 1 FROM ec_montes WHERE uid = ? AND jour = ? AND reunion = ? AND course = ? AND statut != 'annule'").bind(u.id, v.jour, v.r, v.c).first(); } catch (e) {}
    if (!x) return { erreur: 'Choisis d\'abord ton cheval en monte dans Racing Life, puis commente ta monte.' };
  }
  const entree = v.type === 'monte' ? await nomMonte(db, u.id, v) : entreeFiche(v);
  if (entree && entree.nom && await ficheVerrouillee(db, u.id, entree))
    return { erreur: 'Cette fiche unique a déjà été validée : elle ne peut plus être modifiée.' };
  const deja = await db.prepare("SELECT * FROM ec_commentaires WHERE uid = ? AND cible = ? AND statut <> 'refuse'").bind(u.id, v.cible).first();
  if (deja && deja.paye) return { erreur: 'Ton commentaire a déjà été validé et payé : il ne peut plus être modifié.' };
  // anti-spam : au plus 12 commentaires par heure et par joueur (un par cheval possible)
  const rythme = await db.prepare("SELECT COUNT(*) n FROM ec_commentaires WHERE uid = ? AND cree > datetime('now', '-1 hour')").bind(u.id).first();
  if (!deja && rythme && rythme.n >= 12) return { erreur: 'Doucement : trop de commentaires d\'un coup, réessaie dans un moment.' };
  libelle = String(libelle || '').replace(/\s+/g, ' ').trim().slice(0, 160) || v.cible;
  if (deja) {
    await db.prepare("UPDATE ec_commentaires SET texte = ?, libelle = ?, ecurie = ?, statut = 'attente', cree = datetime('now') WHERE id = ?")
      .bind(texte, libelle, j.nom, deja.id).run();
  } else {
    await db.prepare('INSERT INTO ec_commentaires (cible, libelle, uid, auteur, ecurie, texte) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(v.cible, libelle, u.id, u.pseudo, j.nom, texte).run();
  }
  const fiche = entree && entree.nom ? await synchroniserFiche(db, u.id, entree, texte, 'attente') : null;
  const x = await db.prepare("SELECT * FROM ec_commentaires WHERE uid = ? AND cible = ? AND statut <> 'refuse'").bind(u.id, v.cible).first();
  return { ok: true, commentaire: x ? propre(x, u) : null, prime: COM_PRIME,
    fiche: fiche ? { contextes: fiche.contextes, primeTotale: fiche.primeTotale } : null };
}

export async function supprimerCommentaireTM(db, u, id) {
  await prepCommentairesTM(db);
  const x = await db.prepare('SELECT * FROM ec_commentaires WHERE id = ?').bind(parseInt(id, 10) || 0).first();
  if (!x) return { erreur: 'Commentaire introuvable.' };
  if (!(u.role === 'admin' || u.moderateur || u.id === x.uid)) return { erreur: 'Tu ne peux pas supprimer ce commentaire.' };
  if (x.paye && u.id === x.uid && u.role !== 'admin') return { erreur: 'Commentaire validé et payé : demande à Bruno si tu veux le retirer.' };
  if (u.id === x.uid && x.statut !== 'valide') {
    const v = cibleValide(x.cible);
    const entree = v && v.type === 'monte' ? await nomMonte(db, u.id, v) : entreeFiche(v);
    if (entree && entree.nom) { await effacerFiche(db, u.id, entree); return { ok: true, supprime: x.id }; }
  }
  await db.prepare('DELETE FROM ec_commentaires WHERE id = ?').bind(x.id).run();
  return { ok: true, supprime: x.id };
}

// Administration : la file de validation, dans le tableau de bord Racing Life.
export async function commentairesAValider(db) {
  await prepCommentairesTM(db);
  const r = await db.prepare(`SELECT c.*, j.nom ecurie_actuelle FROM ec_commentaires c
    LEFT JOIN ec_joueurs j ON j.uid = c.uid WHERE c.statut = 'attente' ORDER BY c.id LIMIT 80`).all();
  return (r.results || []).map((x) => ({ id: x.id, cible: x.cible, libelle: x.libelle, auteur: x.auteur,
    ecurie: x.ecurie_actuelle || x.ecurie, texte: x.texte, cree: x.cree, prime: COM_PRIME }));
}

export async function validerCommentaireTM(db, id, ok) {
  await prepCommentairesTM(db);
  const x = await db.prepare('SELECT * FROM ec_commentaires WHERE id = ?').bind(parseInt(id, 10) || 0).first();
  if (!x) return { erreur: 'Commentaire introuvable.' };
  const v = cibleValide(x.cible);
  let entree = v && v.type === 'monte' ? await nomMonte(db, x.uid, v) : entreeFiche(v);
  if (v && v.type === 'concours-tm') {
    const f = await retrouverFicheConcours(db, x.uid, v.jour);
    if (f && f.contexte) entree = { jour: f.contexte.jour, reunion: f.contexte.reunion, course: f.contexte.course,
      nom: f.contexte.nom, fam: f.contexte.fam, num: f.contexte.num };
  }
  if (!ok) {
    if (entree && entree.nom) await refuserFiche(db, x.uid, entree, x.texte);
    else await db.prepare("UPDATE ec_commentaires SET statut = 'refuse' WHERE id = ?").bind(x.id).run();
    return { ok: true };
  }
  if (entree && entree.nom) {
    const fiche = await validerFiche(db, x.uid, entree, x.texte);
    const paye = !!(fiche && fiche.payes.length);
    return { ok: true, paye, prime: fiche ? fiche.total : 0,
      fiche: fiche ? { contextes: fiche.contextes, payes: fiche.payes, total: fiche.total } : null };
  }
  if (x.statut === 'valide') return { ok: true, paye: !!x.paye };
  const j = await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(x.uid).first();
  const ops = [db.prepare("UPDATE ec_commentaires SET statut = 'valide', paye = ?, valide = datetime('now') WHERE id = ? AND statut = 'attente'")
    .bind(j ? 1 : 0, x.id)];
  if (j) ops.push(...mouv(db, x.uid, jourParis(0), 'commentaire', COM_PRIME,
    `Commentaire validé · ${x.libelle}`, null, `com-${x.uid}-${x.cible}`));
  await db.batch(ops);
  return { ok: true, paye: !!j, prime: j ? COM_PRIME : 0 };
}

// Vraie fiche du cheval (01/01/2027, Bruno) : les commentaires validés doivent
// alimenter la fiche du cheval concerné, pas rester seulement dans la case où
// ils ont été écrits. Course du cheval, Un cheval par course et monte sont
// rattachés au cheval précis ; le commentaire de sélection du concours, qui
// porte sur plusieurs chevaux, n'est pas recopié sur chaque fiche.
export async function commentairesCheval(db, nom, fam) {
  await prepCommentairesTM(db);
  nom = String(nom || '').trim().toUpperCase();
  fam = fam === 'Galop' ? 'Galop' : 'Trot';
  if (!nom) return [];
  let r;
  try {
    r = await db.prepare(`SELECT c.id, c.cible, c.libelle, c.texte, c.cree, c.auteur,
        COALESCE(j.nom, c.ecurie) ecurie, u.pseudo,
        m.jour monte_jour, m.reunion monte_reunion, m.course monte_course, m.hippo monte_hippo
      FROM ec_commentaires c
      LEFT JOIN ec_joueurs j ON j.uid = c.uid
      LEFT JOIN users u ON u.id = c.uid
      LEFT JOIN ec_montes m ON m.uid = c.uid
        AND c.cible = 'monte:' || m.jour || '|' || m.reunion || '|' || m.course
        AND UPPER(m.cheval) = ? AND m.fam = ?
      WHERE c.statut = 'valide' AND (j.uid IS NULL OR j.bloque = 0)
        AND (
          substr(c.cible, 1, length(?)) = ?
          OR (substr(c.cible, 1, 23) = 'un-par-course-cheval:'
              AND substr(c.cible, length(c.cible) - length(?)) = '|' || ?)
          OR m.id IS NOT NULL
        )
      ORDER BY c.cree DESC, c.id DESC LIMIT 60`)
      .bind(nom, fam, `course-cheval:${fam}|${nom}|`, `course-cheval:${fam}|${nom}|`, nom, nom).all();
  } catch (e) { return []; }
  return (r.results || []).map((x) => {
    const v = cibleValide(x.cible);
    if (!v) return null;
    if (v.type === 'course-cheval') {
      if (v.nom !== nom || v.fam !== fam) return null;
      return { id: x.id, jour: v.jour, reunion: v.r, course: v.c, texte: x.texte,
        libelle: x.libelle, auteur: x.auteur, ecurie: x.ecurie, pseudo: x.pseudo, cree: x.cree, contexte: 'course du cheval' };
    }
    if (v.type === 'un-par-course-cheval') {
      if (v.nom !== nom) return null;
      return { id: x.id, jour: v.jour, reunion: 1, course: v.course, texte: x.texte,
        libelle: x.libelle, auteur: x.auteur, ecurie: x.ecurie, pseudo: x.pseudo, cree: x.cree, contexte: 'Un cheval par course' };
    }
    if (v.type === 'monte' && x.monte_jour) {
      return { id: x.id, jour: x.monte_jour, reunion: x.monte_reunion, course: x.monte_course,
        hippo: x.monte_hippo, texte: x.texte, libelle: x.libelle, auteur: x.auteur,
        ecurie: x.ecurie, pseudo: x.pseudo, cree: x.cree, contexte: 'monte' };
    }
    return null;
  }).filter(Boolean).slice(0, 30);
}

// Page « Mes commentaires » (28/12/2026, Bruno) : retrouver ses commentaires et
// commenter ses chevaux sélectionnés dans « Un cheval par course », hier compris,
// sans avoir à chercher dans les pages du concours.
export async function mesCommentairesTM(db, u) {
  await prepCommentairesTM(db);
  const r = await db.prepare('SELECT * FROM ec_commentaires WHERE uid = ? ORDER BY cree DESC, id DESC LIMIT 50').bind(u.id).all();
  return (r.results || []).map((x) => ({ ...propre(x, u), libelle: x.libelle }));
}
export async function mesSelectionsUnParCourse(db, uid, jours) {
  const par = {};
  for (const j of jours) par[j] = [];
  try {
    const q = jours.map(() => '?').join(',');
    const r = await db.prepare(`SELECT jour, course, cheval, nom, statut, place, gain, mise FROM ec_cdj
      WHERE uid = ? AND jeu = 'course' AND jour IN (${q}) ORDER BY jour, course`).bind(uid, ...jours).all();
    for (const x of (r.results || [])) if (par[x.jour]) par[x.jour].push(
      { course: x.course, cheval: x.cheval, nom: x.nom, statut: x.statut, place: x.place, gain: x.gain, mise: x.mise });
  } catch (e) { /* table pas encore créée : aucune sélection */ }
  return jours.map((jour) => ({ jour, chevaux: par[jour] }));
}
