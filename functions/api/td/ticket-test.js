import { json, initDb, noDb } from '../../_auth.js';
import { ticketTest } from '../../_ticket_test.js';
import { chevalJourAuto } from '../../_cheval_jour.js';
import { gestion500 } from '../../_gestion500.js';
import { jourParis } from '../../_jeu.js';

// Ticket test de Bruno : public, en lecture seule. Le ticket du jour est figé avant le départ
// depuis le classement commun déjà publié, puis réglé tout seul aux rapports officiels.
// Le cheval du Quinté et le vrai cheval du jour (toutes réunions, cote 5 contre 1
// minimum) voyagent avec, bilans séparés, sans toucher au ticket test gelé 100 courses.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const q = new URL(request.url).searchParams.get('date');
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(q || '') ? q : jourParis();
  try {
    const t = await ticketTest(env.DB, iso);
    try { t.chevalJour = await chevalJourAuto(env.DB, iso); t.vraiChevalJour = t.chevalJour.vrai || null; } catch (e) { t.chevalJour = null; t.vraiChevalJour = null; }
    // Gestion d'étude 500 € par jeu (01/01/2027) : après le figement du ticket
    // et des deux chevaux, chaque caisse gèle sa ligne du jour. Le ticket test
    // et le concours ne sont pas touchés.
    try { t.gestion500 = await gestion500(env.DB, iso); } catch (e) { t.gestion500 = null; }
    return json(t);
  }
  catch (e) { return json({ erreur: 'Ticket test indisponible pour le moment.' }, 502); }
}
