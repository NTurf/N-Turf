import { json, initDb, noDb } from '../../_auth.js';
import { ticketTest } from '../../_ticket_test.js';
import { jourParis } from '../../_jeu.js';

// Ticket test de Bruno : public, en lecture seule. Le ticket du jour est figé avant le départ
// depuis le classement commun déjà publié, puis réglé tout seul aux rapports officiels.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const q = new URL(request.url).searchParams.get('date');
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(q || '') ? q : jourParis();
  try { return json(await ticketTest(env.DB, iso)); }
  catch (e) { return json({ erreur: 'Ticket test indisponible pour le moment.' }, 502); }
}
