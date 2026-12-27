import { json, initDb, currentUser, peutPublier, ecrireContenu, noDb } from '../../_auth.js';
import { enrichirQuinte } from '../../_quinte.js';
import { calculerQuinteTelephone, enregistrerQuinteTelephone, listerQuinteTelephone } from '../../_quinte_calcul.js';
import { figerChevalJour } from '../../_cheval_jour.js';

// Outil Quinté téléphone (27/12/2026), Administration seulement : Bruno remplit
// le tableau sans son fichier, le site calcule TCR / ALGO / synthèse comme le
// fichier, enregistre en privé, et publie seulement s'il le demande. La course
// part ensuite dans son fichier maître à l'export (synchronisation).
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  const courses = await listerQuinteTelephone(env.DB);
  return json({ courses: courses.map((c) => ({ date: c.date, etat: c.etat, maj: c.maj, d: c.d })) });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  let corps;
  try { corps = await request.json(); } catch { return json({ erreur: 'Données illisibles.' }, 400); }
  let d;
  try { d = calculerQuinteTelephone(corps && corps.saisie); }
  catch (e) { return json({ erreur: e.message }, 400); }
  const iso = d.date.split('/').reverse().join('-');
  let action = corps.action || 'enregistrer'; // enregistrer | attente | publier
  // Publier une journée à venir ne doit jamais écraser le Quinté du jour :
  // elle part en attente, Bruno basculera quand la journée en cours sera finie.
  const auj = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  if (action === 'publier' && iso > auj) action = 'attente';
  await enregistrerQuinteTelephone(env.DB, iso, d, action === 'publier' ? 'publie' : action);
  let resume = null;
  if (action === 'publier' || action === 'attente') {
    const copie = JSON.parse(JSON.stringify(d));
    try { resume = (await enrichirQuinte(env.DB, copie)).resume; } catch (e) { resume = null; }
    if (action === 'attente') await ecrireContenu(env.DB, 'quinte_attente', copie);
    else {
      await ecrireContenu(env.DB, 'quinte', copie);
      await ecrireContenu(env.DB, 'quinte-' + iso, copie);
      try { await figerChevalJour(env.DB, iso); } catch (e) { /* figé avant le départ par la page Ticket */ }
    }
  }
  return json({ ok: true, action, d, quinte: resume });
}
