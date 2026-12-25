import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { initActeurs, TYPES, nettoyer, ficheDe, photosDe, MAX_PHOTOS, MAX_PHOTOS_NTURF, annuaireListe } from '../../_acteurs.js';

// L'administrateur peut ouvrir n'importe quelle fiche (?fiche=12) pour la remplir à la place du pro (« N-TURF s'en charge »)
async function laFiche(db, u, ficheId) {
  const id = parseInt(ficheId, 10);
  if (id && u.role === 'admin') return { f: await db.prepare('SELECT * FROM acteurs_fiches WHERE id = ?').bind(id).first(), parAdmin: true };
  return { f: await ficheDe(db, u.id), parAdmin: false };
}
const sortie = async (db, f, parAdmin) => ({ id: f.id, type: f.type, visible: !!f.visible, masque: !!f.masque, maj: f.maj, ...JSON.parse(f.data), photos: await photosDe(db, f.id), parAdmin, geree: !f.user_id, maxPhotos: (parAdmin || !f.user_id) ? MAX_PHOTOS_NTURF : MAX_PHOTOS });

// Espace pro : la demande d'accès, puis la gestion de sa propre fiche
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ connecte: false });
  const { f, parAdmin } = await laFiche(env.DB, u, new URL(request.url).searchParams.get('fiche'));
  if (parAdmin && !f) return json({ connecte: true, erreur: 'Fiche introuvable.' }, 404);
  if (f) return json({ connecte: true, fiche: await sortie(env.DB, f, parAdmin) });
  const d = await env.DB.prepare('SELECT type, nom, statut, quand FROM acteurs_demandes WHERE user_id = ? AND type <> \'proprietaire\' ORDER BY id DESC LIMIT 1').bind(u.id).first();
  return json({ connecte: true, demande: d || null });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Connecte-toi d\'abord à ton compte.' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande invalide.' }, 400); }
  const { f, parAdmin } = await laFiche(env.DB, u, b.fiche);
  if (parAdmin && !f) return json({ erreur: 'Fiche introuvable.' }, 404);

  if (b.action === 'demande') {
    if (f) return json({ erreur: 'Tu as déjà ta fiche.' }, 400);
    const enCours = await env.DB.prepare("SELECT 1 AS o FROM acteurs_demandes WHERE user_id = ? AND statut = 'attente' AND type <> \'proprietaire\'").bind(u.id).first();
    if (enCours) return json({ erreur: 'Ta demande est déjà en attente.' }, 400);
    if (!TYPES[b.type]) return json({ erreur: 'Choisis ce que tu es : éleveur, entraîneur ou écurie.' }, 400);
    const nom = String(b.nom || '').trim().slice(0, 120);
    const verif = String(b.verif || '').trim().slice(0, 300);
    if (nom.length < 2) return json({ erreur: 'Indique le nom de ton élevage, de ton écurie ou ton nom d\'entraîneur.' }, 400);
    if (verif.length < 3) return json({ erreur: 'Indique un moyen de vérifier que c\'est bien toi.' }, 400);
    const hippo = b.type === 'hippodrome' ? String(b.hippo || '').replace(/[^a-z0-9-]/g, '').slice(0, 40) : null;
    const moi = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(u.id).first();
    await env.DB.prepare('INSERT INTO acteurs_demandes (user_id, type, nom, verif, message, hippo, demandeur_pseudo, demandeur_email, origine) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(u.id, b.type, nom, verif, String(b.message || '').trim().slice(0, 1000), hippo, u.pseudo, (moi && moi.email) || null, 'compte').run();
    return json({ ok: true });
  }

  if (!f) return json({ erreur: 'Ta fiche n\'est pas encore ouverte.' }, 403);
  // le pro modifie : l'administrateur est averti ; l'administrateur modifie lui-même : pas d'alerte pour lui
  const signaler = () => env.DB.prepare("UPDATE acteurs_fiches SET maj = datetime('now'), maj_vue = ? WHERE id = ?").bind(parAdmin ? 1 : 0, f.id).run();

  if (b.action === 'enregistrer') {
    const d = nettoyer(b.data), avant = JSON.parse(f.data);
    d.hippo = avant.hippo || '';
    if (avant.par) d.par = avant.par;
    if (avant.source) d.source = avant.source;
    if (avant.photosFixes) d.photosFixes = avant.photosFixes;
    if (avant.attenteVerif) d.attenteVerif = 1; // en attente de vérification : seul N-TURF lève l'attente
    if (avant.annuaire) d.annuaire = annuaireListe(avant.annuaire);
    if (avant.enPreparation && !d.presentation) d.enPreparation = 1; // mention levée dès qu'une présentation est écrite
    if (d.nom.length < 2) return json({ erreur: 'Le nom de la fiche est obligatoire.' }, 400);
    await env.DB.prepare('UPDATE acteurs_fiches SET data = ?, visible = ? WHERE id = ?').bind(JSON.stringify(d), b.visible ? 1 : 0, f.id).run();
    await signaler();
    return json({ ok: true });
  }
  if (b.action === 'photo') {
    if (typeof b.data !== 'string' || !b.data.startsWith('data:image/jpeg;base64,')) return json({ erreur: 'Image invalide.' }, 400);
    if (b.data.length > 1000000) return json({ erreur: 'Image trop lourde.' }, 400);
    const n = (await photosDe(env.DB, f.id)).length;
    const max = (parAdmin || !f.user_id) ? MAX_PHOTOS_NTURF : MAX_PHOTOS;
    if (n >= max) return json({ erreur: 'Il y a déjà ' + max + ' photos : supprimes-en une d\'abord.' }, 400);
    await env.DB.prepare('INSERT INTO acteurs_photos (fiche_id, data, ordre) VALUES (?, ?, ?)').bind(f.id, b.data, n + 1).run();
    await signaler();
    return json({ ok: true });
  }
  if (b.action === 'photoSuppr' || b.action === 'photoPremiere') {
    const pid = parseInt(b.id, 10);
    const p = await env.DB.prepare('SELECT id FROM acteurs_photos WHERE id = ? AND fiche_id = ?').bind(pid, f.id).first();
    if (!p) return json({ erreur: 'Photo introuvable.' }, 404);
    if (b.action === 'photoSuppr') await env.DB.prepare('DELETE FROM acteurs_photos WHERE id = ?').bind(pid).run();
    else await env.DB.prepare('UPDATE acteurs_photos SET ordre = CASE WHEN id = ? THEN 0 ELSE ordre + 1 END WHERE fiche_id = ?').bind(pid, f.id).run();
    await signaler();
    return json({ ok: true });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
