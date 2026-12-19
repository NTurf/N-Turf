// Carnet privé du cheval (19/12/2026) — voir functions/_carnet.js pour les règles.
// GET  ?cheval=NOM&pays=FR   : ce qui est public (photos, nouvelles rendues publiques) + mon accès éventuel
// GET  ?mes=1                : mes carnets et le nombre de nouveautés (pastille) ; l'administrateur voit aussi les demandes
// GET  ?id=N                 : le carnet (membres seulement)
// GET  ?inv=JETON            : à quoi mène cette invitation
// GET  ?photo=N              : une photo (toujours publique)
// POST {action:…}            : demander, decider (admin), inviter, rejoindre, publier, supprimer, public, retirer, lu
import { json, initDb, currentUser, noDb } from '../_auth.js';
import { octets, depuisCache, mettreEnCache } from '../_image.js';
import { initCarnet, ROLES, GENRES, MAX_PHOTOS_POST, nomCheval, videoOk, membre, nonLus } from '../_carnet.js';

const PAYS = /^(FR|SE|FI|NO|DK|BE|DE|NL|HK|IT)$/;
const jeton = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function photosPost(db, postIds) {
  if (!postIds.length) return {};
  const L = (await db.prepare(`SELECT id, post_id FROM cn_photos WHERE post_id IN (${postIds.map(() => '?').join(',')}) ORDER BY id`).bind(...postIds).all()).results || [];
  const R = {}; L.forEach((p) => { (R[p.post_id] = R[p.post_id] || []).push(p.id); }); return R;
}
const sortiePost = (p, ph) => ({ id: p.id, genre: p.genre, genreNom: GENRES[p.genre] || p.genre, texte: p.texte || '', video: p.video || '', public: !!p.public,
  quand: p.quand, auteur: p.pseudo || '', auteurId: p.user_id, role: ROLES[p.role] || '', photos: ph[p.id] || [] });

export async function onRequestGet(ctx) {
  const { request, env } = ctx;
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await initCarnet(db);
  const q = new URL(request.url).searchParams;

  const pid = Number(q.get('photo') || 0);
  if (pid) {
    const c = await depuisCache(request); if (c) return c;
    const p = await db.prepare('SELECT data FROM cn_photos WHERE id = ?').bind(pid).first();
    if (!p) return new Response('Introuvable', { status: 404 });
    const bin = octets(p.data); mettreEnCache(ctx, request, bin);
    return new Response(bin, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=604800' } });
  }

  const u = await currentUser(db, request);

  if (q.get('cheval')) {
    const nom = nomCheval(q.get('cheval')), pays = PAYS.test(q.get('pays') || '') ? q.get('pays') : 'FR';
    const c = await db.prepare("SELECT id, statut FROM cn_carnets WHERE cheval = ? AND pays = ? AND statut != 'refuse' ORDER BY id DESC").bind(nom, pays).first();
    if (!c) return json({ carnet: null });
    const photos = c.statut === 'ouvert' ? ((await db.prepare('SELECT id FROM cn_photos WHERE carnet_id = ? ORDER BY id DESC LIMIT 24').bind(c.id).all()).results || []).map((x) => x.id) : [];
    const P = c.statut === 'ouvert' ? ((await db.prepare(`SELECT p.*, u.pseudo, m.role FROM cn_posts p LEFT JOIN users u ON u.id = p.user_id
      LEFT JOIN cn_membres m ON m.carnet_id = p.carnet_id AND m.user_id = p.user_id WHERE p.carnet_id = ? AND p.public = 1 AND p.genre != 'msg' ORDER BY p.id DESC LIMIT 10`).bind(c.id).all()).results || []) : [];
    const ph = await photosPost(db, P.map((p) => p.id));
    const m = u ? await membre(db, c.id, u.id) : null;
    return json({ carnet: { id: c.id, statut: c.statut, membre: !!m || !!(u && u.role === 'admin') }, photos, publics: P.map((p) => sortiePost(p, ph)) });
  }

  if (!u) return json({ connecte: false });

  if (q.get('inv')) {
    const i = await db.prepare('SELECT i.*, c.cheval, c.statut FROM cn_invits i JOIN cn_carnets c ON c.id = i.carnet_id WHERE i.jeton = ?').bind(String(q.get('inv'))).first();
    if (!i || i.expire < Date.now() || i.statut !== 'ouvert') return json({ invitation: null });
    return json({ invitation: { cheval: i.cheval, role: ROLES[i.role] || i.role, carnet: i.carnet_id, deja: !!(await membre(db, i.carnet_id, u.id)) } });
  }

  if (q.get('mes')) {
    const L = await nonLus(db, u.id);
    const attente = ((await db.prepare("SELECT id, cheval, statut FROM cn_carnets WHERE gardien_id = ? AND statut = 'attente'").bind(u.id).all()).results || []);
    const out = { carnets: L, total: L.reduce((t, x) => t + x.n, 0), mesDemandes: attente };
    if (u.role === 'admin') out.demandes = ((await db.prepare(`SELECT c.id, c.cheval, c.pays, c.role, c.message, c.cree, u.pseudo FROM cn_carnets c LEFT JOIN users u ON u.id = c.gardien_id
      WHERE c.statut = 'attente' ORDER BY c.id`).all()).results || []).map((x) => Object.assign(x, { roleNom: ROLES[x.role] || x.role }));
    return json(out);
  }

  const id = Number(q.get('id') || 0);
  if (id) {
    const c = await db.prepare('SELECT * FROM cn_carnets WHERE id = ?').bind(id).first();
    const m = c ? await membre(db, id, u.id) : null;
    if (!c || c.statut !== 'ouvert' || (!m && u.role !== 'admin')) return json({ erreur: 'Ce carnet est réservé à la famille du cheval.' }, 403);
    const M = (await db.prepare('SELECT m.user_id, m.role, u.pseudo FROM cn_membres m JOIN users u ON u.id = m.user_id WHERE m.carnet_id = ? ORDER BY m.ajoute').bind(id).all()).results || [];
    const P = (await db.prepare(`SELECT p.*, u.pseudo, m.role FROM cn_posts p LEFT JOIN users u ON u.id = p.user_id
      LEFT JOIN cn_membres m ON m.carnet_id = p.carnet_id AND m.user_id = p.user_id WHERE p.carnet_id = ? ORDER BY p.id DESC LIMIT 300`).bind(id).all()).results || [];
    const ph = await photosPost(db, P.map((p) => p.id));
    const gardien = c.gardien_id === u.id || u.role === 'admin';
    return json({ carnet: { id, cheval: c.cheval, pays: c.pays, fam: c.fam, gardien, gardienId: c.gardien_id, moi: u.id, lu: m ? m.lu : 0 },
      membres: M.map((x) => ({ id: x.user_id, pseudo: x.pseudo, role: ROLES[x.role] || x.role, gardien: x.user_id === c.gardien_id })),
      posts: P.map((p) => sortiePost(p, ph)), roles: ROLES, genres: GENRES, maxPhotos: MAX_PHOTOS_POST });
  }
  return json({ erreur: 'Demande inconnue.' }, 400);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await initCarnet(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Connectez-vous d\'abord (compte N-TURF gratuit).' }, 401);
  let b; try { b = await request.json(); } catch (e) { return json({ erreur: 'Demande illisible.' }, 400); }
  const id = Number(b.id || 0);
  const carnet = id ? await db.prepare('SELECT * FROM cn_carnets WHERE id = ?').bind(id).first() : null;
  const estGardien = carnet && (carnet.gardien_id === u.id || u.role === 'admin');

  if (b.action === 'demander') {
    const nom = nomCheval(b.cheval), pays = PAYS.test(b.pays || '') ? b.pays : 'FR', role = ROLES[b.role] ? b.role : '';
    if (!nom) return json({ erreur: 'Le nom du cheval manque.' }, 400);
    if (!role) return json({ erreur: 'Dites-nous qui vous êtes pour ce cheval : propriétaire, éleveur ou entraîneur.' }, 400);
    const deja = await db.prepare("SELECT id, statut FROM cn_carnets WHERE cheval = ? AND pays = ? AND statut != 'refuse'").bind(nom, pays).first();
    if (deja) return json({ erreur: deja.statut === 'ouvert' ? 'Le carnet de ce cheval existe déjà : demandez à son gardien un lien d\'invitation.' : 'Une demande est déjà en cours pour ce cheval.' }, 400);
    await db.prepare('INSERT INTO cn_carnets (cheval, pays, fam, gardien_id, role, message) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(nom, pays, String(b.fam || '').slice(0, 10), u.id, role, String(b.message || '').slice(0, 600)).run();
    return json({ ok: true, message: 'Demande envoyée. N-TURF vérifie et ouvre le carnet, en général sous 24 heures.' });
  }

  if (b.action === 'decider') {
    if (u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
    if (!carnet || carnet.statut !== 'attente') return json({ erreur: 'Demande introuvable.' }, 404);
    if (b.ouvrir) {
      await db.batch([db.prepare("UPDATE cn_carnets SET statut = 'ouvert' WHERE id = ?").bind(id),
        db.prepare('INSERT OR IGNORE INTO cn_membres (carnet_id, user_id, role) VALUES (?, ?, ?)').bind(id, carnet.gardien_id, carnet.role)]);
    } else await db.prepare("UPDATE cn_carnets SET statut = 'refuse' WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }

  if (b.action === 'rejoindre') {
    const i = await db.prepare('SELECT * FROM cn_invits WHERE jeton = ?').bind(String(b.jeton || '')).first();
    const c = i ? await db.prepare('SELECT statut FROM cn_carnets WHERE id = ?').bind(i.carnet_id).first() : null;
    if (!i || i.expire < Date.now() || !c || c.statut !== 'ouvert') return json({ erreur: 'Ce lien d\'invitation n\'est plus valable. Demandez-en un nouveau.' }, 400);
    await db.prepare('INSERT OR IGNORE INTO cn_membres (carnet_id, user_id, role) VALUES (?, ?, ?)').bind(i.carnet_id, u.id, i.role).run();
    return json({ ok: true, id: i.carnet_id });
  }

  if (!carnet || carnet.statut !== 'ouvert') return json({ erreur: 'Carnet introuvable.' }, 404);
  const m = await membre(db, id, u.id);
  if (!m && u.role !== 'admin') return json({ erreur: 'Ce carnet est réservé à la famille du cheval.' }, 403);

  if (b.action === 'inviter') {
    if (!estGardien) return json({ erreur: 'Seul le gardien du carnet invite.' }, 403);
    const role = ROLES[b.role] ? b.role : 'proprietaire', j = jeton();
    await db.prepare('INSERT INTO cn_invits (jeton, carnet_id, role, expire) VALUES (?, ?, ?, ?)').bind(j, id, role, Date.now() + 14 * 86400000).run();
    return json({ ok: true, lien: 'https://n-turf.net/carnet.html?inv=' + j, role: ROLES[role] });
  }

  if (b.action === 'retirer') {
    if (!estGardien) return json({ erreur: 'Seul le gardien retire un membre.' }, 403);
    if (Number(b.user) === carnet.gardien_id) return json({ erreur: 'Le gardien ne peut pas être retiré.' }, 400);
    await db.prepare('DELETE FROM cn_membres WHERE carnet_id = ? AND user_id = ?').bind(id, Number(b.user)).run();
    return json({ ok: true });
  }

  if (b.action === 'lu') {
    const x = await db.prepare('SELECT MAX(id) AS n FROM cn_posts WHERE carnet_id = ?').bind(id).first();
    if (m) await db.prepare('UPDATE cn_membres SET lu = ? WHERE carnet_id = ? AND user_id = ?').bind((x && x.n) || 0, id, u.id).run();
    return json({ ok: true });
  }

  if (b.action === 'publier') {
    const genre = GENRES[b.genre] ? b.genre : 'msg';
    const texte = String(b.texte || '').trim().slice(0, 4000);
    const video = videoOk(b.video);
    if (video === null) return json({ erreur: 'Lien vidéo non accepté : YouTube, TikTok, Facebook, Instagram ou Vimeo.' }, 400);
    const photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, MAX_PHOTOS_POST).filter((p) => typeof p === 'string' && /^data:image\/jpeg;base64,/.test(p) && p.length < 950000);
    if (!texte && !video && !photos.length) return json({ erreur: 'Écrivez un mot, ajoutez une photo ou un lien vidéo.' }, 400);
    const pub = genre !== 'msg' && estGardien && b.public ? 1 : 0;
    const r = await db.prepare('INSERT INTO cn_posts (carnet_id, user_id, genre, texte, video, public) VALUES (?, ?, ?, ?, ?, ?)').bind(id, u.id, genre, texte, video, pub).run();
    const pidN = r.meta.last_row_id;
    for (const p of photos) await db.prepare('INSERT INTO cn_photos (carnet_id, post_id, data) VALUES (?, ?, ?)').bind(id, pidN, p).run();
    return json({ ok: true, id: pidN });
  }

  if (b.action === 'supprimer' || b.action === 'public') {
    const p = await db.prepare('SELECT * FROM cn_posts WHERE id = ? AND carnet_id = ?').bind(Number(b.post), id).first();
    if (!p) return json({ erreur: 'Publication introuvable.' }, 404);
    if (b.action === 'public') {
      if (!estGardien) return json({ erreur: 'Seul le gardien rend public.' }, 403);
      if (p.genre === 'msg') return json({ erreur: 'La discussion reste toujours privée.' }, 400);
      await db.prepare('UPDATE cn_posts SET public = ? WHERE id = ?').bind(b.valeur ? 1 : 0, p.id).run();
      return json({ ok: true });
    }
    if (p.user_id !== u.id && !estGardien) return json({ erreur: 'Vous ne pouvez supprimer que vos propres publications.' }, 403);
    await db.batch([db.prepare('DELETE FROM cn_photos WHERE post_id = ?').bind(p.id), db.prepare('DELETE FROM cn_posts WHERE id = ?').bind(p.id)]);
    return json({ ok: true });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
