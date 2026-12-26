import { json, initDb, noDb, currentUser } from '../../_auth.js';
import { initActeurs } from '../../_acteurs.js';

// Commentaires des membres sous les photos et sur la page du photographe (26/12/2026, Bruno :
// féliciter le photographe). Membres connectés seulement, nom et date affichés,
// anti-spam basique, Bruno (admin/modérateur) ou l'auteur peut supprimer.
const TYPES = ['photo_pro', 'photo_membre', 'fiche'];

async function ciblePublique(db, type, id) {
  if (!TYPES.includes(type) || !id) return false;
  try {
    if (type === 'photo_pro') {
      const r = await db.prepare(`SELECT p.id FROM acteurs_photos p JOIN acteurs_fiches f ON f.id = p.fiche_id
        WHERE p.id = ? AND p.ordre < 850 AND f.visible = 1 AND f.masque = 0`).bind(id).first();
      return !!r;
    }
    if (type === 'photo_membre') {
      const r = await db.prepare("SELECT id FROM photos_chevaux_membres WHERE id = ? AND statut = 'validee'").bind(id).first();
      return !!r;
    }
    const r = await db.prepare('SELECT data FROM acteurs_fiches WHERE id = ? AND visible = 1 AND masque = 0').bind(id).first();
    if (!r) return false;
    try { return JSON.parse(r.data).metier === 'photographe'; } catch (e) { return false; }
  } catch (e) { return false; }
}

const propre = (c, u) => ({
  id: c.id, cibleType: c.cible_type, cibleId: c.cible_id, auteur: c.auteur,
  texte: c.texte, cree: c.cree,
  peutSupprimer: !!(u && (u.role === 'admin' || u.moderateur || u.id === c.user_id)),
});

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const q = new URL(request.url).searchParams;
  const brut = String(q.get('cibles') || (q.get('type') && q.get('id') ? q.get('type') + ':' + q.get('id') : ''));
  const cibles = [...new Set(brut.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 60)
    .map((s) => { const [type, id] = s.split(':'); return { type, id: parseInt(id, 10) }; })
    .filter((c) => TYPES.includes(c.type) && c.id > 0);
  const u = await currentUser(env.DB, request);
  let commentaires = [];
  if (cibles.length) {
    const cond = cibles.map(() => '(cible_type = ? AND cible_id = ?)').join(' OR ');
    const binds = cibles.flatMap((c) => [c.type, c.id]);
    try {
      const r = await env.DB.prepare(`SELECT * FROM commentaires_photos WHERE supprime = 0 AND (${cond})
        ORDER BY cree ASC, id ASC LIMIT 600`).bind(...binds).all();
      commentaires = (r.results || []).map((c) => propre(c, u));
    } catch (e) { /* table pas encore là */ }
  }
  return json({ commentaires, connecte: !!u, pseudo: u ? u.pseudo : null });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Connecte-toi d\'abord pour commenter.' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande invalide.' }, 400); }

  if (b.action === 'supprimer') {
    const id = parseInt(b.id, 10);
    const c = id && await env.DB.prepare('SELECT * FROM commentaires_photos WHERE id = ? AND supprime = 0').bind(id).first();
    if (!c) return json({ erreur: 'Commentaire introuvable.' }, 404);
    if (!(u.role === 'admin' || u.moderateur || u.id === c.user_id)) return json({ erreur: 'Tu ne peux pas supprimer ce commentaire.' }, 403);
    await env.DB.prepare('UPDATE commentaires_photos SET supprime = 1 WHERE id = ?').bind(id).run();
    return json({ ok: true, supprime: id });
  }

  const type = String(b.cibleType || ''), cibleId = parseInt(b.cibleId, 10);
  const texte = String(b.texte || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!TYPES.includes(type) || !cibleId) return json({ erreur: 'Photo introuvable.' }, 400);
  if (texte.length < 2) return json({ erreur: 'Écris un petit mot d\'abord.' }, 400);
  if ((texte.match(/https?:\/\//gi) || []).length > 1) return json({ erreur: 'Un seul lien par commentaire, merci.' }, 400);
  if (!(await ciblePublique(env.DB, type, cibleId))) return json({ erreur: 'Cette photo n\'est pas publiée.' }, 404);

  // Anti-spam basique : pas de doublon récent, au plus 3 par minute et 20 par heure.
  const doublon = await env.DB.prepare(`SELECT id FROM commentaires_photos WHERE user_id = ? AND texte = ?
    AND supprime = 0 AND cree > datetime('now', '-10 minutes')`).bind(u.id, texte).first();
  if (doublon) return json({ erreur: 'Tu viens déjà de poster ce commentaire.' }, 429);
  const rythme = await env.DB.prepare(`SELECT
    SUM(CASE WHEN cree > datetime('now', '-1 minute') THEN 1 ELSE 0 END) AS minute,
    SUM(CASE WHEN cree > datetime('now', '-1 hour') THEN 1 ELSE 0 END) AS heure
    FROM commentaires_photos WHERE user_id = ?`).bind(u.id).first();
  if (rythme && (rythme.minute >= 3 || rythme.heure >= 20)) return json({ erreur: 'Doucement : trop de commentaires d\'un coup, réessaie dans un moment.' }, 429);

  const r = await env.DB.prepare(`INSERT INTO commentaires_photos (cible_type, cible_id, user_id, auteur, texte)
    VALUES (?, ?, ?, ?, ?)`).bind(type, cibleId, u.id, u.pseudo, texte).run();
  const id = r && r.meta && r.meta.last_row_id;
  const c = id && await env.DB.prepare('SELECT * FROM commentaires_photos WHERE id = ?').bind(id).first();
  return json({ ok: true, commentaire: c ? propre(c, u) : { id, cibleType: type, cibleId, auteur: u.pseudo, texte, cree: '', peutSupprimer: true } });
}
