// Mini discussion de chaque course (28/12/2026, Bruno) : avant ou après la course,
// messages immédiats, sans validation à faire par Bruno et sans aucun fer à gagner.
// C'est séparé des commentaires Turf Manager, qui eux restent validés et primés.
// Bruno et les modérateurs sont prévenus par la cloche et la page « Mes alertes »
// dès qu'un message arrive ; ils peuvent supprimer après coup si besoin.
import { jourParis } from './_acces.js';

export const DISC_MAX = 500;
let _pret = false;
export async function prepDiscussionCourse(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS course_discussions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, pays TEXT NOT NULL DEFAULT 'FR', jour TEXT NOT NULL,
      reunion INTEGER NOT NULL, course INTEGER NOT NULL, libelle TEXT,
      uid INTEGER NOT NULL, auteur TEXT NOT NULL, texte TEXT NOT NULL,
      supprime INTEGER NOT NULL DEFAULT 0, cree TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare('CREATE INDEX IF NOT EXISTS course_discussions_course ON course_discussions (pays, jour, reunion, course, supprime, id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS course_discussions_recent ON course_discussions (supprime, id)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS course_discussions_signalements (
      message_id INTEGER NOT NULL, uid INTEGER NOT NULL, cree TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (message_id, uid))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS course_discussions_vues (
      uid INTEGER PRIMARY KEY, dernier_id INTEGER NOT NULL DEFAULT 0, vu TEXT)`),
  ]);
  _pret = true;
}

export function cibleDiscussion(x = {}) {
  const pays = String(x.pays || 'FR').toUpperCase();
  const jour = String(x.jour || '');
  const reunion = parseInt(x.reunion, 10), course = parseInt(x.course, 10);
  if (!['FR', 'SE', 'FI', 'NO', 'DK'].includes(pays)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour) || jour < jourParis(-60) || jour > jourParis(1)) return null;
  if (!(reunion >= 1 && reunion <= 30 && course >= 1 && course <= 30)) return null;
  return { pays, jour, reunion, course };
}
const equipe = (u) => !!(u && (u.role === 'admin' || u.moderateur));
const propre = (x, u) => ({
  id: x.id, pays: x.pays, jour: x.jour, reunion: x.reunion, course: x.course,
  libelle: x.libelle || '', auteur: x.auteur, texte: x.texte, cree: x.cree,
  moi: !!(u && u.id === x.uid),
  peutSupprimer: !!(u && (equipe(u) || u.id === x.uid)),
  peutSignaler: !!(u && u.id !== x.uid && !x.signale_par_moi),
  signalements: equipe(u) ? (x.signalements || 0) : undefined,
});

export async function discussionCourse(db, cible, u) {
  await prepDiscussionCourse(db);
  const r = await db.prepare(`SELECT d.*,
      (SELECT COUNT(*) FROM course_discussions_signalements s WHERE s.message_id = d.id) signalements,
      EXISTS(SELECT 1 FROM course_discussions_signalements s WHERE s.message_id = d.id AND s.uid = ?) signale_par_moi
    FROM course_discussions d
    WHERE d.pays = ? AND d.jour = ? AND d.reunion = ? AND d.course = ? AND d.supprime = 0
    ORDER BY d.id DESC LIMIT 80`).bind(u ? u.id : 0, cible.pays, cible.jour, cible.reunion, cible.course).all();
  return (r.results || []).reverse().map((x) => propre(x, u));
}

export async function ecrireDiscussionCourse(db, u, b) {
  await prepDiscussionCourse(db);
  const cible = cibleDiscussion(b);
  if (!cible) return { erreur: 'Discussion impossible sur cette course.' };
  if (u.banni) return { erreur: 'Compte suspendu. Contacte N-TURF.' };
  const texte = String(b.texte || '').replace(/\s+/g, ' ').trim().slice(0, DISC_MAX);
  if (texte.length < 2) return { erreur: 'Écris un petit message d\'abord.' };
  if ((texte.match(/https?:\/\//gi) || []).length > 1) return { erreur: 'Un seul lien par message, merci.' };
  const rythme = await db.prepare(`SELECT
      SUM(cree > datetime('now', '-1 minute')) minute,
      SUM(cree > datetime('now', '-1 hour')) heure,
      SUM(texte = ? AND cree > datetime('now', '-10 minutes')) doublon
    FROM course_discussions WHERE uid = ? AND supprime = 0`).bind(texte, u.id).first();
  if (rythme && rythme.doublon) return { erreur: 'Ce message vient déjà d\'être envoyé.' };
  if (rythme && (rythme.minute >= 3 || rythme.heure >= 20)) return { erreur: 'Doucement : trop de messages d\'un coup, réessaie dans un moment.' };
  const libelle = String(b.libelle || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const ins = await db.prepare(`INSERT INTO course_discussions
    (pays, jour, reunion, course, libelle, uid, auteur, texte) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(cible.pays, cible.jour, cible.reunion, cible.course, libelle, u.id, u.pseudo, texte).run();
  const id = ins && ins.meta && ins.meta.last_row_id;
  const x = id && await db.prepare('SELECT * FROM course_discussions WHERE id = ?').bind(id).first();
  return { ok: true, message: x ? propre(x, u) : null };
}

export async function supprimerDiscussionCourse(db, u, id) {
  await prepDiscussionCourse(db);
  const x = await db.prepare('SELECT * FROM course_discussions WHERE id = ? AND supprime = 0').bind(parseInt(id, 10) || 0).first();
  if (!x) return { erreur: 'Message introuvable.' };
  if (!(equipe(u) || u.id === x.uid)) return { erreur: 'Tu ne peux pas supprimer ce message.' };
  await db.prepare('UPDATE course_discussions SET supprime = 1 WHERE id = ?').bind(x.id).run();
  return { ok: true, supprime: x.id };
}

export async function signalerDiscussionCourse(db, u, id) {
  await prepDiscussionCourse(db);
  const x = await db.prepare('SELECT * FROM course_discussions WHERE id = ? AND supprime = 0').bind(parseInt(id, 10) || 0).first();
  if (!x) return { erreur: 'Message introuvable.' };
  if (x.uid === u.id) return { erreur: 'Tu peux supprimer ton propre message.' };
  await db.prepare('INSERT OR IGNORE INTO course_discussions_signalements (message_id, uid) VALUES (?, ?)').bind(x.id, u.id).run();
  return { ok: true, signale: x.id };
}

// Alerte Bruno / modérateurs : nombre de messages des autres depuis leur dernière
// visite de « Mes alertes », et les derniers messages avec le lien vers la course.
export async function alertesDiscussion(db, u) {
  if (!equipe(u)) return { n: 0, messages: [] };
  await prepDiscussionCourse(db);
  const vue = await db.prepare('SELECT dernier_id FROM course_discussions_vues WHERE uid = ?').bind(u.id).first();
  const dernier = (vue && vue.dernier_id) || 0;
  const compte = await db.prepare(`SELECT COUNT(*) n FROM course_discussions
    WHERE supprime = 0 AND uid <> ? AND id > ?`).bind(u.id, dernier).first();
  const r = await db.prepare(`SELECT d.*,
      (SELECT COUNT(*) FROM course_discussions_signalements s WHERE s.message_id = d.id) signalements,
      EXISTS(SELECT 1 FROM course_discussions_signalements s WHERE s.message_id = d.id AND s.uid = ?) signale_par_moi
    FROM course_discussions d WHERE d.supprime = 0 ORDER BY d.id DESC LIMIT 30`).bind(u.id).all();
  return { n: (compte && compte.n) || 0,
    messages: (r.results || []).map((x) => ({ ...propre(x, u), nouveau: x.id > dernier && x.uid !== u.id })) };
}

export async function discussionVue(db, u) {
  if (!equipe(u)) return;
  await prepDiscussionCourse(db);
  const max = await db.prepare('SELECT COALESCE(MAX(id), 0) id FROM course_discussions').first();
  await db.prepare(`INSERT INTO course_discussions_vues (uid, dernier_id, vu) VALUES (?, ?, datetime('now'))
    ON CONFLICT(uid) DO UPDATE SET dernier_id = excluded.dernier_id, vu = excluded.vu`)
    .bind(u.id, (max && max.id) || 0).run();
}
