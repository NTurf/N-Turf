import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { prepVideosVitrine, nomPlateforme, retirerVideo } from '../../_videos_vitrine.js';

// Modération après coup des photos et vidéos (28/12/2026, choix de Bruno,
// comme sur TikTok) : publication directe, Bruno n'a pas à tout visionner.
// Administrateur seulement : il voit les envois signalés (masqués dès trois
// signalements) et les derniers publiés, puis remet en ligne ou retire.
async function base(env, request) {
  if (!env.DB) return { err: noDb() };
  const db = env.DB;
  await initDb(db);
  await prepVideosVitrine(db);
  const u = await currentUser(db, request);
  if (!u || u.role !== 'admin') return { err: json({ erreur: 'Réservé à l’administrateur.' }, 403) };
  return { db, u };
}

const vue = (r) => ({
  id: r.id, pseudo: r.pseudo, type: r.type || 'video', contexte: r.contexte || 'vitrine',
  ficheId: r.fiche_id || null, ficheNom: r.fiche_nom || null,
  plateforme: r.plateforme, plateformeNom: nomPlateforme(r.plateforme),
  url: r.url, embedUrl: r.embed_url, couverture: r.couverture || null,
  titre: r.titre, description: r.description || '', categorie: r.categorie,
  jour: r.jour || null, statut: r.statut, cree: r.cree,
  signalements: r.nb_signalements || 0, motifs: r.motifs || '',
});
const nomFiche = (r) => {
  try { return JSON.parse(r.fiche_data || '{}').nom || null; } catch (e) { return null; }
};

export async function onRequestGet({ request, env }) {
  const { err, db } = await base(env, request);
  if (err) return err;
  const attente = (await db.prepare(
    `SELECT v.*, u.pseudo, af.data AS fiche_data,
       (SELECT COUNT(*) FROM fm_media_signalements s WHERE s.media_id = v.id) AS nb_signalements,
       (SELECT GROUP_CONCAT(s2.motif, ' · ') FROM fm_media_signalements s2 WHERE s2.media_id = v.id AND s2.motif IS NOT NULL) AS motifs
     FROM fm_videos v
     JOIN users u ON u.id = v.user_id
     LEFT JOIN acteurs_fiches af ON af.id = v.fiche_id
     WHERE v.statut IN ('signale', 'attente') AND u.banni = 0 ORDER BY v.maj ASC LIMIT 50`
  ).all()).results || [];
  const recentes = (await db.prepare(
    `SELECT v.*, u.pseudo, af.data AS fiche_data,
       (SELECT COUNT(*) FROM fm_media_signalements s WHERE s.media_id = v.id) AS nb_signalements,
       (SELECT GROUP_CONCAT(s2.motif, ' · ') FROM fm_media_signalements s2 WHERE s2.media_id = v.id AND s2.motif IS NOT NULL) AS motifs
     FROM fm_videos v
     JOIN users u ON u.id = v.user_id
     LEFT JOIN acteurs_fiches af ON af.id = v.fiche_id
     WHERE v.statut = 'valide' ORDER BY v.valide_le DESC, v.cree DESC LIMIT 12`
  ).all()).results || [];
  const avecNom = (r) => vue({ ...r, fiche_nom: nomFiche(r) });
  return json({ attente: attente.map(avecNom), recentes: recentes.map(avecNom) });
}

export async function onRequestPost({ request, env }) {
  const { err, db, u } = await base(env, request);
  if (err) return err;
  let b = {};
  try { b = await request.json(); } catch (e) { return json({ erreur: 'Requête invalide.' }, 400); }
  const id = +b.id || 0;
  if (!id) return json({ erreur: 'Envoi introuvable.' }, 400);
  if (b.action === 'supprimer') {
    const r = await retirerVideo(db, u, id);
    return r.erreur ? json(r, 404) : json(r);
  }
  if (b.action !== 'valider' && b.action !== 'refuser') return json({ erreur: 'Action inconnue.' }, 400);
  const statut = b.action === 'valider' ? 'valide' : 'refuse';
  if (statut === 'valide') {
    // Remis en ligne par Bruno : les signalements sont effacés, repart à zéro.
    await db.prepare('DELETE FROM fm_media_signalements WHERE media_id = ?').bind(id).run();
  }
  const r = await db.prepare(
    `UPDATE fm_videos SET statut = ?, valide_le = CASE WHEN ? = 'valide' THEN datetime('now') ELSE NULL END,
       maj = datetime('now') WHERE id = ?`
  ).bind(statut, statut, id).run();
  if (!r.meta || !r.meta.changes) return json({ erreur: 'Envoi introuvable.' }, 404);
  return json({ ok: true, statut });
}
