import { initDb, currentUser, noDb } from '../../_auth.js';
import { avancerCotes, etatCotes } from '../../_etude_cotes.js';
// Étude Jouer/Passer du Multi (12/12/2026) : page à laisser ouverte, elle récupère les cotes PMU
// du 01/11 au 11/12 par paquets de 15 courses et se recharge seule jusqu'à « Terminé ».
const page = (corps, recharger) => new Response(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${recharger ? '<meta http-equiv="refresh" content="4">' : ''}<title>Cotes · étude Multi</title></head>
<body style="font-family:system-ui,sans-serif;background:#dbe9f7;color:#0e2a55;padding:24px;font-size:20px">${corps}</body></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!u || u.role !== 'admin') return page('<b>Réservé à l\'administrateur</b> : connecte-toi sur n-turf.net puis rouvre ce lien.', false);
  try { await avancerCotes(env.DB, 15, true); } catch (e) {}
  const a = await etatCotes(env.DB);
  const fini = a.jf >= a.jt && a.cf >= a.ct && a.ct > 0;
  return page(`<h2 style="margin-top:0">Récupération des cotes PMU</h2>
<p>Jours lus : <b>${a.jf} / ${a.jt}</b></p><p>Courses lues (cotes + rapports) : <b>${a.cf} / ${a.ct}</b></p>
<p style="font-size:26px;font-weight:bold;color:${fini ? '#1a7f37' : '#0e2a55'}">${fini ? 'Terminé ✔ — tu peux fermer cette page.' : 'En cours… laisse la page ouverte.'}</p>`, !fini);
}
