import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { prepAnnonces, controlerAnnonce, photosDe, CATS, PAYS_A, MAX_PHOTOS, DUREE } from '../../_annonces.js';

// Petites annonces des Coulisses des Courses (05/12/2026)
// GET ?pays=FR&cat=…&q=…        : annonces publiées (public)          GET ?id=…   : une annonce (publiée, ou la sienne / admin)
// GET ?mes=1                    : mes annonces (membre connecté)       GET ?attente=1 : annonces à valider (administrateur)
// POST {action:'deposer', pays, cat, titre, texte, prix, region, contact}  → en attente de validation
// POST {action:'modifier', id, …} (repasse en validation) · {action:'retirer', id} · {action:'prolonger', id}
// POST {action:'photo', id, data} · {action:'photoSuppr', id, photo}
// Administrateur : {action:'valider', id} · {action:'refuser', id, motif} · {action:'supprimer', id}
const vue = async (db, x, complet) => ({ id: x.id, pays: x.pays, cat: x.cat, catNom: CATS[x.cat] || x.cat, titre: x.titre, texte: complet ? x.texte : x.texte.slice(0, 220),
  prix: x.prix || '', region: x.region || '', contact: complet ? x.contact : undefined, statut: x.statut, motif: x.motif || '', publiee: x.publiee, expire: x.expire,
  auteur: x.pseudo, photos: await photosDe(db, x.id) });

export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await prepAnnonces(db);
  const q = new URL(request.url).searchParams;
  const u = (q.get('id') || q.get('mes') || q.get('attente')) ? await currentUser(db, request) : null;
  const pub = "statut = 'publiee' AND expire > datetime('now')";
  if (q.get('id')) {
    const x = await db.prepare('SELECT a.*, u.pseudo FROM pa_annonces a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = ?').bind(+q.get('id')).first();
    if (!x) return json({ erreur: 'Annonce introuvable.' }, 404);
    const visible = x.statut === 'publiee' && x.expire > new Date().toISOString().replace('T', ' ').slice(0, 19);
    const moi = u && (u.role === 'admin' || u.id === x.user_id);
    if (!visible && !moi) return json({ erreur: 'Annonce introuvable ou plus en ligne.' }, 404);
    return json({ annonce: await vue(db, x, true), moi: !!moi });
  }
  if (q.get('mes')) {
    if (!u) return json({ erreur: 'Connecte-toi pour voir tes annonces.' }, 401);
    const L = (await db.prepare("SELECT a.*, ? AS pseudo FROM pa_annonces a WHERE user_id = ? AND statut != 'supprimee' ORDER BY id DESC").bind(u.pseudo, u.id).all()).results || [];
    return json({ annonces: await Promise.all(L.map((x) => vue(db, x, true))), cats: CATS, pays: PAYS_A, maxPhotos: MAX_PHOTOS, duree: DUREE });
  }
  if (q.get('attente')) {
    if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
    const L = (await db.prepare("SELECT a.*, u.pseudo FROM pa_annonces a LEFT JOIN users u ON u.id = a.user_id WHERE a.statut = 'attente' ORDER BY a.maj").all()).results || [];
    return json({ annonces: await Promise.all(L.map((x) => vue(db, x, true))) });
  }
  const pays = PAYS_A[String(q.get('pays') || '').toUpperCase()] ? String(q.get('pays')).toUpperCase() : 'FR';
  const cat = CATS[q.get('cat')] ? q.get('cat') : null, mot = String(q.get('q') || '').trim().slice(0, 40).replace(/[%_]/g, '');
  const args = [pays].concat(cat ? [cat] : []).concat(mot ? ['%' + mot + '%', '%' + mot + '%'] : []);
  const L = (await db.prepare(`SELECT a.*, u.pseudo FROM pa_annonces a LEFT JOIN users u ON u.id = a.user_id WHERE ${pub} AND a.pays = ?${cat ? ' AND a.cat = ?' : ''}${mot ? ' AND (a.titre LIKE ? OR a.texte LIKE ?)' : ''}
    ORDER BY a.publiee DESC LIMIT 100`).bind(...args).all()).results || [];
  const nb = (await db.prepare(`SELECT cat, COUNT(*) AS n FROM pa_annonces WHERE ${pub} AND pays = ? GROUP BY cat`).bind(pays).all()).results || [];
  return json({ pays, cats: CATS, parCat: Object.fromEntries(nb.map((x) => [x.cat, x.n])), annonces: await Promise.all(L.map((x) => vue(db, x, false))) });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await prepAnnonces(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Connecte-toi pour déposer une annonce.' }, 401);
  let b = {}; try { b = await request.json(); } catch (e) { return json({ erreur: 'Requête invalide.' }, 400); }
  const admin = u.role === 'admin';
  const a0 = b.id ? await db.prepare('SELECT * FROM pa_annonces WHERE id = ?').bind(+b.id).first() : null;
  const sienne = a0 && (a0.user_id === u.id || admin);

  if (b.action === 'deposer') {
    const n = (await db.prepare("SELECT COUNT(*) AS n FROM pa_annonces WHERE user_id = ? AND statut = 'attente'").bind(u.id).first()).n;
    if (n >= 5 && !admin) return json({ erreur: 'Tu as déjà 5 annonces en attente de validation : patiente un peu.' }, 400);
    const c = controlerAnnonce(b); if (c.erreur) return json({ erreur: c.erreur }, 400);
    const a = c.a;
    const r = await db.prepare('INSERT INTO pa_annonces (user_id, pays, cat, titre, texte, prix, region, contact) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(u.id, a.pays, a.cat, a.titre, a.texte, a.prix, a.region, a.contact).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }
  if (!sienne) return json({ erreur: 'Annonce introuvable.' }, 404);
  if (b.action === 'modifier') {
    const c = controlerAnnonce(b); if (c.erreur) return json({ erreur: c.erreur }, 400);
    const a = c.a;
    await db.prepare("UPDATE pa_annonces SET pays = ?, cat = ?, titre = ?, texte = ?, prix = ?, region = ?, contact = ?, statut = CASE WHEN ? THEN statut ELSE 'attente' END, motif = NULL, maj = datetime('now') WHERE id = ?")
      .bind(a.pays, a.cat, a.titre, a.texte, a.prix, a.region, a.contact, admin ? 1 : 0, a0.id).run();
    return json({ ok: true });
  }
  if (b.action === 'retirer') { await db.prepare("UPDATE pa_annonces SET statut = 'retiree', maj = datetime('now') WHERE id = ?").bind(a0.id).run(); return json({ ok: true }); }
  if (b.action === 'prolonger') {
    if (a0.statut !== 'publiee') return json({ erreur: 'Seule une annonce publiée se prolonge.' }, 400);
    await db.prepare(`UPDATE pa_annonces SET expire = datetime(MAX(expire, datetime('now')), '+${DUREE} days') WHERE id = ?`).bind(a0.id).run();
    return json({ ok: true });
  }
  if (b.action === 'photo') {
    const d = String(b.data || '');
    if (!/^data:image\/jpeg;base64,/.test(d) || d.length > 1000000) return json({ erreur: 'Photo trop lourde ou illisible.' }, 400);
    const n = (await photosDe(db, a0.id)).length;
    if (n >= MAX_PHOTOS) return json({ erreur: `${MAX_PHOTOS} photos au plus.` }, 400);
    await db.prepare('INSERT INTO pa_photos (annonce_id, data, ordre) VALUES (?, ?, ?)').bind(a0.id, d, n + 1).run();
    if (!admin && a0.statut === 'publiee') await db.prepare("UPDATE pa_annonces SET statut = 'attente', maj = datetime('now') WHERE id = ?").bind(a0.id).run();
    return json({ ok: true });
  }
  if (b.action === 'photoSuppr') { await db.prepare('DELETE FROM pa_photos WHERE id = ? AND annonce_id = ?').bind(+b.photo, a0.id).run(); return json({ ok: true }); }
  if (!admin) return json({ erreur: 'Action inconnue.' }, 400);
  if (b.action === 'valider') {
    await db.prepare(`UPDATE pa_annonces SET statut = 'publiee', motif = NULL, publiee = COALESCE(publiee, datetime('now')),
      expire = CASE WHEN expire IS NULL OR expire < datetime('now') THEN datetime('now', '+${DUREE} days') ELSE expire END WHERE id = ?`).bind(a0.id).run();
    return json({ ok: true });
  }
  if (b.action === 'refuser') { await db.prepare("UPDATE pa_annonces SET statut = 'refusee', motif = ? WHERE id = ?").bind(String(b.motif || '').slice(0, 300), a0.id).run(); return json({ ok: true }); }
  if (b.action === 'supprimer') { await db.batch([db.prepare('DELETE FROM pa_photos WHERE annonce_id = ?').bind(a0.id), db.prepare("UPDATE pa_annonces SET statut = 'supprimee' WHERE id = ?").bind(a0.id)]); return json({ ok: true }); }
  return json({ erreur: 'Action inconnue.' }, 400);
}
