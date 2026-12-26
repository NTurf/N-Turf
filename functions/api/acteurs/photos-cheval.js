import { json, initDb, noDb, currentUser } from '../../_auth.js';
import { initActeurs, nomComparable } from '../../_acteurs.js';
import { octets } from '../../_image.js';

// Photos validées par Bruno pour la fiche d'un cheval (26/12/2026), crédit toujours au nom de l'auteur :
// - photographe pro : photo aussi sur sa page, lien vers sa page (et son site s'il vend ses photos) ;
// - passionné de passage à l'hippodrome : photo + petit texte, nom du cheval obligatoire.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const q = new URL(request.url).searchParams;
  // Servir la photo d'un passionné : publique si validée, sinon auteur et administrateur seulement
  const pid = parseInt(q.get('photo'), 10);
  if (pid) {
    let p = null;
    try { p = await env.DB.prepare('SELECT data, statut, user_id FROM photos_chevaux_membres WHERE id = ?').bind(pid).first(); } catch (e) { /* */ }
    if (!p) return new Response('Introuvable', { status: 404 });
    const publique = p.statut === 'validee';
    if (!publique) {
      const u = await currentUser(env.DB, request);
      if (!u || (u.role !== 'admin' && u.id !== p.user_id)) return new Response('Introuvable', { status: 404 });
    }
    return new Response(octets(p.data), { headers: { 'content-type': 'image/jpeg', 'cache-control': publique ? 'public, max-age=86400' : 'private, no-store' } });
  }
  const nom = String(q.get('nom') || '').trim();
  const fam = q.get('fam') === 'Galop' || q.get('fam') === 'G' ? 'G' : (q.get('fam') ? 'T' : '');
  if (nom.length < 2) return json({ photos: [] });
  const cible = nomComparable(nom);
  let photos = [];
  try {
    const r = await env.DB.prepare(`SELECT p.id, p.cheval, p.cheval_fam, p.fiche_id, f.data FROM acteurs_photos p
      JOIN acteurs_fiches f ON f.id = p.fiche_id
      WHERE p.cheval IS NOT NULL AND p.ordre < 850 AND f.visible = 1 AND f.masque = 0
      ORDER BY p.id DESC LIMIT 60`).all();
    photos = (r.results || [])
      .filter((p) => nomComparable(p.cheval) === cible && (!fam || !p.cheval_fam || p.cheval_fam === fam))
      .map((p) => { let d = {}; try { d = JSON.parse(p.data); } catch (e) { /* */ }
        return { id: p.id, type: 'photo_pro', src: '/api/acteurs/photo?id=' + p.id, auteur: d.nom || '', ficheId: p.fiche_id, lien: d.lien || '' }; })
      .filter((p) => p.auteur);
  } catch (e) { /* colonnes pas encore là */ }
  try {
    const r = await env.DB.prepare("SELECT id, auteur, cheval, cheval_fam, texte FROM photos_chevaux_membres WHERE statut = 'validee' ORDER BY id DESC LIMIT 60").all();
    photos = photos.concat((r.results || [])
      .filter((p) => nomComparable(p.cheval) === cible && (!fam || !p.cheval_fam || p.cheval_fam === fam))
      .map((p) => ({ id: p.id, type: 'photo_membre', src: '/api/acteurs/photos-cheval?photo=' + p.id, auteur: p.auteur, texte: p.texte || '' })));
  } catch (e) { /* table pas encore là */ }
  return json({ photos });
}

// Le passionné poste sa photo depuis la fiche du cheval : nom du cheval obligatoire,
// petit texte, crédit à son nom, en attente de validation par Bruno.
export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await initActeurs(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Connecte-toi d\'abord à ton compte pour poster ta photo.' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ erreur: 'Demande invalide.' }, 400); }
  const cheval = String(b.cheval || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const fam = b.fam === 'G' || b.fam === 'Galop' ? 'G' : (b.fam === 'T' || b.fam === 'Trot' ? 'T' : '');
  if (cheval.length < 2 || !fam) return json({ erreur: '❌ Photo refusée : le nom du cheval photographié est obligatoire.' }, 400);
  if (typeof b.data !== 'string' || !b.data.startsWith('data:image/jpeg;base64,') || b.data.length > 1000000) return json({ erreur: 'Photo invalide ou trop lourde.' }, 400);
  const att = await env.DB.prepare("SELECT COUNT(*) AS n FROM photos_chevaux_membres WHERE user_id = ? AND statut = 'attente'").bind(u.id).first();
  if (att && att.n >= 12) return json({ erreur: 'Tu as déjà 12 photos en attente de validation.' }, 400);
  await env.DB.prepare('INSERT INTO photos_chevaux_membres (user_id, auteur, cheval, cheval_fam, texte, data) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(u.id, u.pseudo, cheval, fam, String(b.texte || '').replace(/\s+/g, ' ').trim().slice(0, 500), b.data).run();
  return json({ ok: true, attente: true, cheval });
}
