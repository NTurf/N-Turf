import { json, initDb, currentUser, peutPublier, noDb } from '../../_auth.js';
import { initQuinte } from '../../_quinte.js';

// Export du fichier Quinté corrigé (Administration seulement) : une ligne par course.
export async function onRequestGet({ request, env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB);
  const u = await currentUser(env.DB, request);
  if (!peutPublier(u)) return json({ erreur: 'Réservé à l\'administration.' }, 403);
  await initQuinte(env.DB);
  const rows = ((await env.DB.prepare('SELECT date, data FROM quinte_prive ORDER BY date').all()).results) || [];
  const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const liste = (a) => (a || []).join('-');
  const L = [['date','hippodrome','discipline','distance','allocation','corde','signal','plus_cite_unique',
    'frequence_7','cites_1_fois','doublons','3_fois_ou_plus','rang4_la_lb','rang4_lc_ld','mini_la_lb',
    'mini_la_lb_avec_2e_rang4','mini_lc_ld','mini_lc_ld_sans_dernier','dernier_lc_ld','arrivee','drivers','cotes']];
  for (const r of rows) {
    const d = JSON.parse(r.data), m = d.marqueurs || {}, c = d.course || {}, ch = d.chevaux || [];
    L.push([r.date, c.hippo || '', c.discipline || '', c.distance || '', c.allocation || '', c.corde || '',
      liste(m.signal), m.plusCiteUnique || '', liste(m.frequence7), liste(m.citations && m.citations.une),
      liste(m.citations && m.citations.doublons),
      (m.citations && m.citations.plus || []).map((x) => x.n + '(' + x.fois + 'x)').join('-'),
      liste(m.ab && m.ab.rang4), liste(m.cd && m.cd.rang4), liste(m.miniAB), liste(m.miniAB3),
      liste(m.miniCD), liste(m.miniCDsans), m.dernierCD || '', liste(d.arrivee),
      ch.filter((x) => x.monte).map((x) => x.n + ':' + x.monte).join(' | '),
      ch.filter((x) => x.cote).map((x) => x.n + ':' + x.cote).join(' | ')]);
  }
  return new Response('\uFEFF' + L.map((x) => x.map(esc).join(';')).join('\r\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="quinte-corrige.csv"', 'cache-control': 'no-store' },
  });
}
