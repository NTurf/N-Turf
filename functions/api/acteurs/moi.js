import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { initActeurs, TYPES, nettoyer, ficheDe, photosDe, MAX_PHOTOS, MAX_PHOTOS_NTURF, annuaireListe, journeesPropres, nomComparable } from '../../_acteurs.js';
import { prepVideosVitrine, soumettreMediaDirect, mesMediasContexte } from '../../_videos_vitrine.js';

// L'administrateur peut ouvrir n'importe quelle fiche (?fiche=12) pour la remplir à la place du pro (« N-TURF s'en charge »)
async function laFiche(db, u, ficheId) {
  const id = parseInt(ficheId, 10);
  if (id && u.role === 'admin') return { f: await db.prepare('SELECT * FROM acteurs_fiches WHERE id = ?').bind(id).first(), parAdmin: true };
  return { f: await ficheDe(db, u.id), parAdmin: false };
}
const sortie = async (db, f, parAdmin) => {
  let photosCheval = [];
  try {
    const r = await db.prepare('SELECT id, cheval, cheval_fam, ordre FROM acteurs_photos WHERE fiche_id = ? AND cheval IS NOT NULL ORDER BY id DESC').bind(f.id).all();
    photosCheval = (r.results || []).map((p) => ({ id: p.id, cheval: p.cheval, fam: p.cheval_fam, attente: p.ordre >= 900 }));
  } catch (e) { /* colonnes pas encore là */ }
  // Vidéos et photos envoyées directement depuis le téléphone (28/12/2026)
  let medias = [];
  try { await prepVideosVitrine(db); medias = await mesMediasContexte(db, f.user_id || 0, 'coulisses', f.id); } catch (e) { /* table pas encore là */ }
  return { id: f.id, type: f.type, visible: !!f.visible, masque: !!f.masque, maj: f.maj, ...JSON.parse(f.data), photos: await photosDe(db, f.id), photosCheval, medias, parAdmin, geree: !f.user_id, maxPhotos: (parAdmin || !f.user_id) ? MAX_PHOTOS_NTURF : MAX_PHOTOS };
};
const estPhotographe = (f) => { try { return JSON.parse(f.data).metier === 'photographe'; } catch (e) { return false; } };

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
    if (avant.journees) d.journees = journeesPropres(avant.journees); // journées validées : jamais effacées par un enregistrement
    if (avant.journeeAttente) d.journeeAttente = journeesPropres(avant.journeeAttente);
    if (avant.enPreparation && !d.presentation) d.enPreparation = 1; // mention levée dès qu'une présentation est écrite
    if (d.nom.length < 2) return json({ erreur: 'Le nom de la fiche est obligatoire.' }, 400);
    await env.DB.prepare('UPDATE acteurs_fiches SET data = ?, visible = ? WHERE id = ?').bind(JSON.stringify(d), b.visible ? 1 : 0, f.id).run();
    await signaler();
    return json({ ok: true });
  }
  // Annoncer une journée (dirigeant d'hippodrome) : en attente de validation par Bruno,
  // sauf si c'est Bruno lui-même (mode N-TURF) : alors elle paraît tout de suite.
  if (b.action === 'journee' || b.action === 'journeeRetirer') {
    if (f.type !== 'hippodrome') return json({ erreur: 'Réservé aux dirigeants d\'hippodrome.' }, 403);
    const d = JSON.parse(f.data);
    d.journees = journeesPropres(d.journees); d.journeeAttente = journeesPropres(d.journeeAttente);
    if (b.action === 'journeeRetirer') {
      const i = parseInt(b.index, 10);
      const j = d.journeeAttente[i];
      if (!j) return json({ erreur: 'Journée introuvable.' }, 404);
      if (j.photo) await env.DB.prepare('DELETE FROM acteurs_photos WHERE id = ? AND fiche_id = ? AND ordre >= 900').bind(j.photo, f.id).run();
      d.journeeAttente.splice(i, 1);
    } else {
      const date = String(b.date || ''), titre = String(b.titre || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      const dt = new Date(date + 'T12:00:00Z'), auj = new Date(); auj.setUTCHours(0, 0, 0, 0);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(dt) || dt < auj || dt > new Date(auj.getTime() + 730 * 864e5)) return json({ erreur: 'Choisis une date à venir.' }, 400);
      if (titre.length < 3) return json({ erreur: 'Donne un titre à ta journée (ex. Journée des familles).' }, 400);
      if (!parAdmin && d.journeeAttente.length >= 6) return json({ erreur: 'Tu as déjà 6 journées en attente de validation.' }, 400);
      let photo = null;
      if (b.photo) {
        if (typeof b.photo !== 'string' || !b.photo.startsWith('data:image/jpeg;base64,') || b.photo.length > 1000000) return json({ erreur: 'Photo invalide ou trop lourde.' }, 400);
        const ins = await env.DB.prepare('INSERT INTO acteurs_photos (fiche_id, data, ordre) VALUES (?, ?, ?)').bind(f.id, b.photo, parAdmin ? 850 : 900).run();
        photo = ins.meta.last_row_id;
      }
      (parAdmin ? d.journees : d.journeeAttente).push({ date, titre, photo });
      d.journees = journeesPropres(d.journees); d.journeeAttente = journeesPropres(d.journeeAttente);
    }
    await env.DB.prepare('UPDATE acteurs_fiches SET data = ? WHERE id = ?').bind(JSON.stringify(d), f.id).run();
    await signaler();
    return json({ ok: true, attente: !parAdmin });
  }
  // Photo de photographe (26/12/2026) : nom du cheval obligatoire, choisi dans la recherche
  // (homonymes départagés par la discipline), validation par Bruno, puis double affichage :
  // Vidéo ou photo envoyée directement depuis le téléphone (28/12/2026,
  // demande de Bruno : « cela aussi disponible pour turf pro »). Le fichier
  // est chez l'hébergeur gratuit extérieur, qui a fabriqué le lien. Parution
  // sur la fiche publique après validation par Bruno.
  if (b.action === 'media_direct') {
    await prepVideosVitrine(env.DB);
    const r = await soumettreMediaDirect(env.DB, u, b,
      { contexte: 'coulisses', ficheId: f.id, categorieForcee: 'presentation' });
    return r.erreur ? json(r, 400) : json(r);
  }
  if (b.action === 'media_supprimer') {
    await prepVideosVitrine(env.DB);
    const r = parAdmin
      ? await env.DB.prepare("DELETE FROM fm_videos WHERE id = ? AND contexte = 'coulisses' AND fiche_id = ?").bind(+b.id || 0, f.id).run()
      : await env.DB.prepare("DELETE FROM fm_videos WHERE id = ? AND contexte = 'coulisses' AND fiche_id = ? AND user_id = ?").bind(+b.id || 0, f.id, u.id).run();
    return json({ ok: !!(r.meta && r.meta.changes) });
  }
  // sa page à son nom + la fiche du cheval signée. Sans cheval : refus clair.
  if (b.action === 'photoCheval' || b.action === 'photoChevalRetirer') {
    if (!parAdmin && !estPhotographe(f)) return json({ erreur: 'Réservé aux photographes.' }, 403);
    if (b.action === 'photoChevalRetirer') {
      const pid = parseInt(b.id, 10);
      const p = await env.DB.prepare('SELECT id, ordre FROM acteurs_photos WHERE id = ? AND fiche_id = ? AND cheval IS NOT NULL').bind(pid, f.id).first();
      if (!p) return json({ erreur: 'Photo introuvable.' }, 404);
      await env.DB.prepare('DELETE FROM acteurs_photos WHERE id = ?').bind(pid).run();
      await signaler();
      return json({ ok: true });
    }
    const cheval = String(b.cheval || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const fam = b.fam === 'G' ? 'G' : (b.fam === 'T' ? 'T' : '');
    if (cheval.length < 2 || !fam) return json({ erreur: '❌ Photo refusée : le nom du cheval est obligatoire. Cherche le cheval et touche son nom dans la liste.' }, 400);
    if (typeof b.data !== 'string' || !b.data.startsWith('data:image/jpeg;base64,') || b.data.length > 1000000) return json({ erreur: 'Photo invalide ou trop lourde.' }, 400);
    // Le cheval doit exister sur le site, dans la discipline choisie (anti-homonyme)
    let trouve = null;
    try {
      const r1 = await env.DB.prepare('SELECT cheval AS nom, disc FROM an_partants WHERE cheval IS NOT NULL AND upper(cheval) = upper(?) LIMIT 20').bind(cheval).all();
      trouve = (r1.results || []).find((x) => (/trot|ATTELE|MONTE/i.test(x.disc || '') ? 'T' : 'G') === fam) || null;
      if (!trouve) {
        const r2 = await env.DB.prepare("SELECT nom, fam FROM ch_fiches WHERE pays = 'FR' AND upper(nom) = upper(?) LIMIT 20").bind(cheval).all();
        trouve = (r2.results || []).find((x) => (x.fam === 'Trot' ? 'T' : 'G') === fam) || null;
      }
    } catch (e) { /* annuaire pas prêt : on refuse plutôt que deviner */ }
    if (!trouve) return json({ erreur: '❌ Cheval introuvable sur le site dans cette discipline : choisis-le dans la liste de recherche.' }, 400);
    const att = await env.DB.prepare('SELECT COUNT(*) AS n FROM acteurs_photos WHERE fiche_id = ? AND cheval IS NOT NULL AND ordre >= 900').bind(f.id).first();
    if (!parAdmin && att && att.n >= 12) return json({ erreur: 'Tu as déjà 12 photos en attente de validation.' }, 400);
    const ordre = parAdmin ? (await photosDe(env.DB, f.id)).length + 1 : 900;
    await env.DB.prepare('INSERT INTO acteurs_photos (fiche_id, data, ordre, cheval, cheval_fam) VALUES (?, ?, ?, ?, ?)').bind(f.id, b.data, ordre, String(trouve.nom).trim(), fam).run();
    await signaler();
    return json({ ok: true, attente: !parAdmin, cheval: String(trouve.nom).trim() });
  }
  if (b.action === 'photo') {
    if (!parAdmin && estPhotographe(f)) return json({ erreur: '❌ Photo refusée sans le nom du cheval : utilise « 📸 Photo d\'un cheval » ci-dessus.' }, 400);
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
