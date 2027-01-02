import { json, initDb, currentUser, lireContenu, noDb } from '../../_auth.js';

// Études du jour (images), réservées aux membres connectés
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u) return json({ erreur: 'Connectez-vous pour voir cette page.' }, 401);
  const out = {};
  for (const g of ['etquinte', 'etquinte-en', 'etpick5', 'etr1', 'etout', 'ettrot']) out[g] = await lireContenu(env.DB, 'hippo_' + g);
  // Date du Quinté+ réellement affiché : le soir, l'analyse Hippodrome peut
  // déjà être sur demain alors que le contenu Quinté+ est encore sur
  // aujourd'hui. On retient la plus récente des deux dates, pour que les
  // photos d'Études Quinté+ soient celles du Quinté affiché, jamais celles
  // de la veille (01/01/2027, Bruno et Hervé).
  const q = await lireContenu(env.DB, 'quinte');
  const hippo = await lireContenu(env.DB, 'hippo_quinte');
  const iso = (d) => /^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('-') : '';
  out.quinteDate = (q && q.date) || null;
  out.hippoDate = (hippo && hippo.date) || null;
  out.quinteAfficheDate = iso(out.hippoDate) > iso(out.quinteDate) ? out.hippoDate : out.quinteDate;
  return json(out);
}
