// GET /api/qualifications : séances de qualification du trot (7 jours passés + à venir) avec les qualifiés.
// GET /api/qualifications?resume=1 : la dernière séance terminée (alerte des pages Turf Pro).
import { calendrier, resultats } from '../_qualifs.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' } });

export async function onRequestGet({ request, env }) {
  const db = env.DB, q = new URL(request.url).searchParams;
  let cal;
  try { cal = await calendrier(db); } catch (e) { return json({ erreur: 'Les qualifications ne sont pas disponibles pour le moment.', seances: [] }, 200); }
  const finies = cal.filter((s) => s.termine && !s.annule);
  if (q.get('resume')) {
    const s = finies[0]; if (!s) return json({ derniere: null });
    let r = null; try { r = await resultats(db, s); } catch (e) {}
    const m = r && r.chevaux[0];
    return json({ derniere: { jour: s.jour, hippo: s.hippo, qualifies: r ? r.qualifies : s.qualifies, meilleur: m ? { nom: m.nom, red: m.red } : null } });
  }
  const out = [];
  for (const s of cal) {
    const o = Object.assign({}, s);
    if (s.termine && !s.annule) { try { const r = await resultats(db, s); if (r) { o.presentes = r.presentes; o.qualifies = r.qualifies; o.chevaux = r.chevaux; } } catch (e) { o.chevaux = null; } }
    out.push(o);
  }
  return json({ seances: out, source: 'LeTrot' });
}
