import { json, initDb, currentUser, noDb } from '../../_auth.js';
import { preparer } from '../../_pmu.js';
import { prepAnnuaire, enfilerJour, avancerAnnuaire } from '../../_annuaire.js';

// Administration de l'annuaire : rattrapage des jours passés, avancement, masquer / remettre une fiche
// POST {action:'jour', jour:'AAAA-MM-JJ'} · {action:'avancer'} · {action:'masquer', id, masque:1|0}
export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db); await preparer(db); await prepAnnuaire(db);
  const u = await currentUser(db, request);
  if (!u || u.role !== 'admin') return json({ erreur: 'Réservé à l\'administrateur.' }, 403);
  let b = {}; try { b = await request.json(); } catch (e) { return json({ erreur: 'Requête invalide.' }, 400); }
  if (b.action === 'jour') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.jour || '')) return json({ erreur: 'Date invalide.' }, 400);
    const r = await enfilerJour(db, b.jour);
    return json({ ok: true, courses: r ? r.nb : 0 });
  }
  if (b.action === 'avancer') return json({ ok: true, ...(await avancerAnnuaire(db, 15, [], true)) });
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
