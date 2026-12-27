import { json, initDb, currentUser, lireContenu, noDb } from '../../_auth.js';
import { cpcAvecCoeurs } from '../../_coeurs.js';
import { extrasResultats } from '../../_td.js';
import { quinteVisiteur, cpcVisiteur, cpcPublic, coursesVisiteur, limitation } from '../../_acces.js';
import { completerScoreQuinte } from '../../_quinte.js';

// Archives : la liste des jours, ou tout ce qui a été donné un jour précis (?jour=2026-11-22)
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  // visiteur (04/12/2026) : bilans, arrivées, rapports, tickets et les 3 premiers de chaque sélection ; le reste aux membres
  const u = await currentUser(env.DB, request), V = !u;
  const jour = new URL(request.url).searchParams.get('jour');
  const arch = await lireContenu(env.DB, 'cpc_archive');
  const courses = (arch && arch.courses) || [];
  const iso = (d) => String(d || '').split('/').reverse().join('-');
  if (!jour) {
    const r = await env.DB.prepare("SELECT cle FROM contenu WHERE cle LIKE 'tickets-____-__-__' OR cle LIKE 'quinte-____-__-__' OR cle LIKE 'cpc-____-__-__'").all();
    const s = new Set((r.results || []).map((x) => x.cle.slice(-10)));
    courses.forEach((c) => s.add(iso(c.d)));
    return json({ visiteur: V, jours: [...s].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort().reverse() });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) return json({ erreur: 'Date invalide.' }, 400);
  const tickets = await lireContenu(env.DB, 'tickets-' + jour);
  let extras = null; try { extras = tickets ? await extrasResultats(env.DB, jour, tickets.extras) : null; } catch (e) { extras = null; }
  const quinte = await lireContenu(env.DB, 'quinte-' + jour), cpc = await cpcAvecCoeurs(env.DB, 'cpc-' + jour, 'coeurs-' + jour), crs = courses.filter((c) => iso(c.d) === jour);
  // 15/12/2026 : membre qui n'a joué ni aujourd'hui ni ce jour-là = 3 premiers, comme un visiteur
  const lim = await limitation(env.DB, u, jour), J = lim === 'jouer';
  // Cases colorées comme le jour même, même pour une journée saisie sur le site
  // sans la page Score du fichier (27/12/2026).
  if (!lim && quinte) await completerScoreQuinte(env.DB, quinte);
  return json({
    jour, visiteur: V, jouer: J,
    quinte: lim ? quinteVisiteur(quinte, J) : quinte,
    tickets,
    extras,
    cpc: lim ? cpcVisiteur(cpc, J) : cpcPublic(cpc),
    courses: lim ? coursesVisiteur(crs) : crs,
  });
}
