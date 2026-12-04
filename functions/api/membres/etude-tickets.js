import { json, initDb, currentUser, lireContenu, noDb } from '../../_auth.js';
import { preparer, BASE, cache, get, detailCourse } from '../../_pmu.js';
import { touchesTicket, rapportsQuinte } from '../../_touches_quinte.js';
import { etudeQuinte } from '../../_etudes_auto.js';
import { fabriquerTickets, resultatTickets } from '../../_tickets_tableau.js';

// Études tickets : les 3 « Tickets Tableau » du Quinté+ publié (tableau sur 7 lignes : A-D, Pondéré, Synthèse, Perso),
// avec les non-partants retirés et, une fois la course courue, ce que chaque ticket a touché.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  const db = env.DB; await initDb(db);
  const u = await currentUser(db, request);
  if (!u) return json({ erreur: 'Connectez-vous pour voir cette page.' }, 401);
  const q = await lireContenu(db, 'quinte');
  if (!q || !q.date || !q.lignes || !Array.isArray(q.lignes.A) || !q.lignes.A.length) return json({ vide: true });
  // partants, non-partants et arrivée du PMU (si le PMU ne répond pas, on garde les tickets du fichier)
  let pmu = null;
  try { await preparer(db); pmu = await etudeQuinte(db); } catch (e) { pmu = null; }
  const okPmu = pmu && !pmu.vide && pmu.date === q.date && Array.isArray(pmu.lignes) && pmu.lignes.length;
  const partants = okPmu ? new Set(pmu.lignes.map((x) => x.n)) : null;
  const tous = new Set([...(q.lignes.A || []), ...(q.lignes.B || []), ...(q.lignes.C || []), ...(q.lignes.D || []), ...(q.pondere || []), ...(q.synthese || []), ...(q.perso || [])].map(Number));
  const np = partants ? [...tous].filter((n) => !partants.has(n)) : [];
  const tickets = fabriquerTickets(q, np);
  const noms = {}; if (okPmu) pmu.lignes.forEach((x) => { noms[x.n] = x.nom; });
  const arrivee = okPmu && Array.isArray(pmu.arrivee) ? pmu.arrivee : [];
  // ce que chaque ticket a touché, avec le rapport (ordre / désordre, Multi)
  let touches = null;
  if (arrivee.length >= 3) {
    let raps = [], variantes;
    try { const x = await rapportsQuinte(db, q.date.split('/').reverse().join('-'), q, { cache, get, BASE, detailCourse }); raps = x.raps; variantes = x.variantes; } catch (e) { raps = []; }
    touches = tickets.map((tk) => ({ t: tk.t, touches: touchesTicket(tk.chevaux, arrivee, raps, variantes) }));
  }
  return json({ touches,
    date: q.date, discipline: q.discipline || '', hippodrome: okPmu ? pmu.hippodrome : '', libelle: okPmu ? pmu.libelle : '',
    lignes: q.lignes, pondere: q.pondere || [], nonPartants: np, noms, tickets,
    arrivee: arrivee.slice(0, 5), resultats: resultatTickets(tickets, arrivee),
  });
}
