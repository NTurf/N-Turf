import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { nettoyerHtml } from '../../_analyses.js';
import { prepJournal, lienBillet, REPORTAGE_PRIME, indexerEnAttente } from '../../_journal.js';
import { prepEcurie, mouv, fil } from '../../_ecurie.js';
import { jourParis } from '../../_acces.js';

// Écriture du Journal : rédacteurs autorisés (leurs billets) et administrateur (tous, et la validation)
async function base(env, request) {
  if (!env.DB) return { err: noDb() };
  await initDb(env.DB); await prepJournal(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u || !u.redacteur) return { err: json({ erreur: 'Réservé aux rédacteurs autorisés.' }, 403) };
  return { u, admin: u.role === 'admin' };
}

export async function onRequestGet({ request, env }) {
  const { err, u, admin } = await base(env, request); if (err) return err;
  const q = admin
    ? env.DB.prepare(`SELECT b.id, b.titre, b.texte, b.statut, b.cree, b.publie_le, b.type, b.paye, u.pseudo AS auteur FROM billets b JOIN users u ON u.id = b.auteur_id ORDER BY CASE b.statut WHEN 'attente' THEN 0 ELSE 1 END, b.id DESC LIMIT 300`)
    : env.DB.prepare(`SELECT b.id, b.titre, b.texte, b.statut, b.cree, b.publie_le, u.pseudo AS auteur FROM billets b JOIN users u ON u.id = b.auteur_id WHERE b.auteur_id = ? ORDER BY b.id DESC LIMIT 300`).bind(u.id);
  const r = await q.all();
  return json({ admin, pseudo: u.pseudo, billets: (r.results || []).map((b) => ({ ...b, lien: lienBillet(b) })) });
}

export async function onRequestPost({ request, env }) {
  const { err, u, admin } = await base(env, request); if (err) return err;
  let b; try { b = await request.json(); } catch { return json({ erreur: 'Données illisibles.' }, 400); }
  const db = env.DB;
  const cible = b.id ? await db.prepare('SELECT id, auteur_id, statut FROM billets WHERE id = ?').bind(+b.id || 0).first() : null;
  if (b.id && (!cible || (!admin && cible.auteur_id !== u.id))) return json({ erreur: 'Billet introuvable.' }, 404);

  if (b.action === 'supprimer') { await db.prepare('DELETE FROM billets WHERE id = ?').bind(cible.id).run(); return json({ ok: true }); }
  if (b.action === 'valider' || b.action === 'refuser' || b.action === 'retirer') {
    if (!admin) return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
    if (!cible) return json({ erreur: 'Billet introuvable.' }, 404);
    if (b.action === 'valider') {
      await db.prepare("UPDATE billets SET statut = 'publie', publie_le = COALESCE(publie_le, datetime('now')) WHERE id = ?").bind(cible.id).run();
      // 21/12/2026 : un reportage Turf Manager publié rapporte 10 000 fers à son auteur (une seule fois)
      const rp = await db.prepare("SELECT id, titre, auteur_id, type, paye FROM billets WHERE id = ?").bind(cible.id).first();
      if (rp && rp.type === 'reportage' && !rp.paye) {
        await prepEcurie(db);
        if (await db.prepare('SELECT 1 FROM ec_joueurs WHERE uid = ?').bind(rp.auteur_id).first()) {
          await db.batch([db.prepare('UPDATE billets SET paye = 1 WHERE id = ?').bind(rp.id),
            ...mouv(db, rp.auteur_id, jourParis(0), 'reportage', REPORTAGE_PRIME, `📸 Reportage publié : ${rp.titre}`, null, 'rep-' + rp.id)]);
          const e = await db.prepare('SELECT nom FROM ec_joueurs WHERE uid = ?').bind(rp.auteur_id).first();
          await fil(db, 'reportage', `📸 ${(e && e.nom) || 'Une écurie'} publie un reportage dans le Journal : « ${rp.titre} » (+10 000 fers)`, { cle: 'repf-' + rp.id });
        }
      }
    }
    else await db.prepare('UPDATE billets SET statut = ? WHERE id = ?').bind(b.action === 'refuser' ? 'refuse' : 'attente', cible.id).run();
    // 25/12/2026 : la note ressort sur la fiche des chevaux cités (index automatique)
    try { await indexerEnAttente(db, 5); } catch (e) {}
    return json({ ok: true });
  }

  const titre = String(b.titre || '').trim().slice(0, 140);
  // 21/12/2026 : les photos des reportages (adresse interne /api/ecurie/rphoto) sont gardées quand on modifie le billet
  const IMG = [];
  const brut = String(b.texte || '').replace(/<img[^>]*src="(\/api\/ecurie\/rphoto\?id=\d+)"[^>]*>/gi, (m, src) => { IMG.push(src); return `§IMG${IMG.length - 1}§`; });
  const texte = nettoyerHtml(brut).trim().replace(/§IMG(\d+)§/g, (m, i) => (IMG[+i] ? `<img src="${IMG[+i]}" alt="" style="max-width:100%;border-radius:10px">` : ''));
  if (!titre) return json({ erreur: 'Donne un titre au billet.' }, 400);
  if (!texte || texte.length > 60000) return json({ erreur: 'Texte vide ou trop long.' }, 400);
  if (cible) {
    // un rédacteur qui modifie son billet le renvoie en validation ; l'administrateur garde le statut
    const statut = admin ? cible.statut : 'attente';
    await db.prepare("UPDATE billets SET titre = ?, texte = ?, statut = ?, modifie = datetime('now') WHERE id = ?").bind(titre, texte, statut, cible.id).run();
    try { await indexerEnAttente(db, 5); } catch (e) {}
    return json({ ok: true, statut });
  }
  const statut = admin ? 'publie' : 'attente';
  await db.prepare(`INSERT INTO billets (titre, texte, auteur_id, statut, publie_le) VALUES (?, ?, ?, ?, ${admin ? "datetime('now')" : 'NULL'})`).bind(titre, texte, u.id, statut).run();
  try { await indexerEnAttente(db, 5); } catch (e) {}
  return json({ ok: true, statut });
}
