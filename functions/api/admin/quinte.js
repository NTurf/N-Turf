import { json, initDb, currentUser, peutPublier, ecrireContenu, noDb } from '../../_auth.js';
import { enrichirQuinte, ecartsQuinte } from '../../_quinte.js';
import { figerChevalJour } from '../../_cheval_jour.js';

// Réception du Quinté lu dans le fichier Excel (administrateur seulement).
// 25/12/2026 : le site recalcule tout depuis les lignes A-D, aspire drivers et cotes,
// stocke la version corrigée en privé et fige le suivi gelé avant le départ.
export async function onRequestPost({ request, env }) {
  const attente = new URL(request.url).searchParams.get('attente') === '1';
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  let d;
  try { d = await request.json(); } catch { return json({ erreur: 'Données illisibles.' }, 400); }
  if (JSON.stringify(d).length > 200000) return json({ erreur: 'Données trop volumineuses.' }, 400);
  if (!d || !Array.isArray(d.synthese)) return json({ erreur: 'Synthèse absente.' }, 400);
  const avant = JSON.parse(JSON.stringify({ citations: d.citations || null, communs: d.communs || null }));
  let resume = null;
  try {
    const r = await enrichirQuinte(env.DB, d);
    resume = r.resume; resume.ecarts = ecartsQuinte(avant, d);
  } catch (e) { resume = null; }
  if (attente) { await ecrireContenu(env.DB, 'quinte_attente', d); return json({ ok: true, attente: true, quinte: resume }); }
  await ecrireContenu(env.DB, 'quinte', d);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(d.date || '')) {
    await ecrireContenu(env.DB, 'quinte-' + d.date.split('/').reverse().join('-'), d);
    // Cheval du jour N-TURF : figé tout seul à la publication, si Bruno n'a rien choisi à la main
    try { await figerChevalJour(env.DB, d.date.split('/').reverse().join('-')); } catch (e) { /* la page Ticket le figera avant le départ */ }
  }
  return json({ ok: true, quinte: resume });
}
