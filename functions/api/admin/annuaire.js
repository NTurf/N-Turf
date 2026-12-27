import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { preparer } from '../../_pmu.js';
import { prepAnnuaire, enfilerJour, avancerAnnuaire, avancerDetails, avancerHistorique, avancerHistoriqueGalop, etatHistorique, reparerEcuries } from '../../_annuaire.js';
import { PAYS, prepInt, enfilerJourInt, avancerInt } from '../../_annuaire_int.js';
import { avancerHistoriqueHippodromes, etatHistoriqueHippodromes } from '../../_hippo_histo.js';

// Administration de l'annuaire : rattrapage des jours passés, avancement, masquer / remettre une fiche
// POST {action:'jour', jour:'AAAA-MM-JJ'} · {action:'avancer'} · {action:'masquer', id, masque:1|0}
export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db); await prepAnnuaire(db);
  const u = await currentUser(db, request);
  if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  let b = {}; try { b = await request.json(); } catch (e) { return json({ erreur: 'Requête invalide.' }, 400); }
  // Annuaires étrangers (05/12/2026) : même actions avec pays:'SE'
  const idp = /^([a-z]{2})-(ent|eco|joc|ele)-/.exec(String(b.id || ''));
  const pays = PAYS[String(b.pays || '').toUpperCase()] ? String(b.pays).toUpperCase() : idp && PAYS[idp[1].toUpperCase()] ? idp[1].toUpperCase() : null;
  if (pays) {
    await prepInt(db);
    if (b.action === 'jour') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.jour || '')) return json({ erreur: 'Date invalide.' }, 400);
      const r = await enfilerJourInt(db, pays, b.jour);
      return json({ ok: true, courses: r ? r.nb : 0 });
    }
    if (b.action === 'avancer') return json({ ok: true, ...(await avancerInt(db, pays, 10, [], true)) });
    if (b.action === 'masquer') { await db.prepare('UPDATE ai_pros SET masque = ? WHERE id = ?').bind(b.masque ? 1 : 0, String(b.id || '')).run(); return json({ ok: true }); }
    if (b.action === 'etat') {
      const n = async (sql) => (await db.prepare(sql).bind(pays).first()).n;
      return json({ ok: true, entraineurs: await n("SELECT COUNT(*) AS n FROM ai_pros WHERE pays = ? AND type = 'entraineur'"), ecuries: await n("SELECT COUNT(*) AS n FROM ai_pros WHERE pays = ? AND type = 'ecurie'"),
        jockeys: await n("SELECT COUNT(*) AS n FROM ai_pros WHERE pays = ? AND type = 'jockey'"), eleveurs: await n("SELECT COUNT(*) AS n FROM ai_pros WHERE pays = ? AND type = 'eleveur'"),
        masques: await n('SELECT COUNT(*) AS n FROM ai_pros WHERE pays = ? AND masque = 1'), courses: await n('SELECT COUNT(*) AS n FROM ai_courses WHERE pays = ? AND etat = 2'), enFile: await n('SELECT COUNT(*) AS n FROM ai_courses WHERE pays = ? AND etat < 2') });
    }
    return json({ erreur: 'Action inconnue.' }, 400);
  }
  if (b.action === 'jour') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.jour || '')) return json({ erreur: 'Date invalide.' }, 400);
    const r = await enfilerJour(db, b.jour);
    return json({ ok: true, courses: r ? r.nb : 0 });
  }
  if (b.action === 'avancer') return json({ ok: true, ...(await avancerAnnuaire(db, 15, [], true)) });
  // détail des courses déjà lues (06/12/2026) : chronos, ferrures, distance, corde, piste
  if (b.action === 'details') {
    const n = await avancerDetails(db, 12);
    return json({ ok: true, traitees: n, reste: (await db.prepare('SELECT COUNT(*) AS n FROM an_courses INDEXED BY an_courses_det WHERE det = 0 AND etat = 2').first()).n });
  }
  // historique trot et galop 2014-2025 (25/12/2026) : avancement par lots depuis l'Administration, état pour Bruno
  if (b.action === 'histo') {
    const r = await avancerHistorique(db, 8, 0); const g = await avancerHistoriqueGalop(db, 8, 0);
    const h = await avancerHistoriqueHippodromes(db, 31, 0);
    return json({ ok: true, ...r, galopFaites: g.faites, hippodromes: h, etat: { ...(await etatHistorique(db)), hippodromes: h } });
  }
  if (b.action === 'histo-etat') return json({ ok: true, etat: { ...(await etatHistorique(db)), hippodromes: await etatHistoriqueHippodromes(db) } });
  if (b.action === 'recompter-ecuries') return json({ ok: true, ...(await reparerEcuries(db, 300)) });
  if (b.action === 'masquer') {
    await db.prepare('UPDATE an_pros SET masque = ? WHERE id = ?').bind(b.masque ? 1 : 0, String(b.id || '')).run();
    return json({ ok: true });
  }
  if (b.action === 'etat') {
    const n = async (sql) => (await db.prepare(sql).first()).n;
    return json({ ok: true, entraineurs: await n("SELECT COUNT(*) AS n FROM an_pros WHERE type = 'entraineur'"), ecuries: await n("SELECT COUNT(*) AS n FROM an_pros WHERE type = 'ecurie'"), jockeys: await n("SELECT COUNT(*) AS n FROM an_pros WHERE type = 'jockey'"), eleveurs: await n("SELECT COUNT(*) AS n FROM an_pros WHERE type = 'eleveur'"),
      masques: await n('SELECT COUNT(*) AS n FROM an_pros WHERE masque = 1'), courses: await n('SELECT COUNT(*) AS n FROM an_courses WHERE etat = 2'), enFile: await n('SELECT COUNT(*) AS n FROM an_courses WHERE etat < 2') });
  }
  return json({ erreur: 'Action inconnue.' }, 400);
}
