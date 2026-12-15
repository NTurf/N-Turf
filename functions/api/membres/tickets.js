import { json, initDb, currentUser, lireContenu, noDb } from '../../_auth.js';
import { extrasResultats } from '../../_td.js';
import { quinteVisiteur, limitation } from '../../_acces.js';

// Les tickets du Quinté+. Ce sont toujours les derniers tickets publiés, avec le Quinté+ de LEUR jour (arrivée, rapports, partants).
// Quand le Quinté+ du lendemain est déjà en ligne mais pas encore ses tickets, ceux de la veille restent lisibles avec leur résultat
// (avant, ils disparaissaient de la page dès la publication du Quinté+ suivant).
const isoDe = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : null);
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  // Les tickets sont ouverts à tous (04/12/2026) ; un visiteur ne reçoit du Quinté+ que les 3 premiers de la synthèse
  const u = await currentUser(env.DB, request);
  const t = await lireContenu(env.DB, 'tickets'), q0 = await lireContenu(env.DB, 'quinte');
  const lim = await limitation(env.DB, u, isoDe(q0 && q0.date)), q = lim ? quinteVisiteur(q0, lim === 'jouer') : q0;
  // cheval du jour, reports et texte publiés avec les tickets, complétés du résultat
  let extras = null; try { extras = t ? await extrasResultats(env.DB, isoDe(t.date), t.extras) : null; } catch (e) { extras = null; }
  if (!t || !t.date || !q || !q.date || t.date === q.date) return json({ tickets: t, quinte: q, extras });
  const iso = isoDe(t.date);
  const qt0 = (iso && (await lireContenu(env.DB, 'quinte-' + iso))) || { date: t.date }, qt = lim ? quinteVisiteur(qt0, lim === 'jouer') : qt0;
  return json({ tickets: t, quinte: qt, veille: true, quinteDuJour: q.date, extras });
}
