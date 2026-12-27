// GET /api/qualifications : séances de qualification du trot (7 jours passés + à venir) avec les qualifiés.
// GET /api/qualifications?resume=1 : la dernière séance terminée (alerte des pages Coulisses des Courses).
import { calendrier, resultats, resultatsGardes, rattraper, publierFiches } from '../_qualifs.js';

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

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
  // Les résultats déjà gardés sont lus d'un coup ; il en manque ? on en cherche quelques-uns à chaque passage (le plus récent d'abord),
  // et toujours celui demandé (?id=)
  const G = await resultatsGardes(db), veut = Number(q.get('id') || 0);
  // Rattrapage historique borné : les anciennes séances sans résultats, début d'année d'abord
  let rattrapage = { cherchees: 0, restantes: 0 };
  try { rattrapage = await rattraper(db, cal, G, 36); } catch (e) {}
  // Fiches Coulisses des Courses des qualifiés déjà gardés : création automatique bornée, comme le rattrapage des résultats
  let fiches = { publiees: 0, restantes: 0 };
  try { fiches = await publierFiches(db, cal, G, 24); } catch (e) {}
  let budget = 4;
  const out = [];
  for (const s of cal) {
    const o = Object.assign({}, s);
    if (s.termine && !s.annule) {
      let r = G[s.id];
      if (!r && (s.id === veut || budget > 0)) { if (s.id !== veut) budget--; try { r = await resultats(db, s); } catch (e) { r = null; } }
      if (r) { o.presentes = r.presentes; o.qualifies = r.qualifies; o.chevaux = r.chevaux; } else o.chevaux = null;
    }
    out.push(o);
  }
  const fin = out.filter((s) => s.termine && !s.annule);
  return json({ seances: out, source: 'LeTrot', couverture: { seances: fin.length, avecResultats: fin.filter((s) => s.chevaux).length,
    depuis: fin.length ? fin[fin.length - 1].jour : null, rattrapageRestant: rattrapage.restantes, fichesRestantes: fiches.restantes } });
}
