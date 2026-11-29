import { json, initDb } from '../../_auth.js';
import { BASE, cache, get, preparer, norm, memeHippo } from '../../_pmu.js';

// Prochaines réunions de chaque hippodrome de France, lues dans le programme du PMU (aujourd'hui et les 3 jours suivants).
// Le PMU ne publie le programme que quelques jours à l'avance. Appel : /api/hippodromes/reunions (toutes) ou ?id=vincennes
const JOURS = 4;

function jourParis(decalage) {
  const d = new Date(Date.now() + decalage * 86400000);
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(d);
  const v = (t) => p.find((x) => x.type === t).value;
  return { pmu: v('day') + v('month') + v('year'), fr: v('day') + '/' + v('month') + '/' + v('year') };
}

// Quel hippodrome de la liste correspond à cette réunion ? D'abord le nom exact, sinon memeHippo (faute de frappe tolérée),
// en gardant le nom le plus proche (« Deauville » ne doit pas tomber sur « Deauville-Clairefontaine »).
// Écritures du PMU : « CAGNES/MER », « ST MALO »… : pour le nom exact, « saint » = « st » et « sur » est ignoré.
const cle = (s) => norm(s).replace(/saint/g, 'st').replace(/sur/g, '');
export function associer(hippos, reunion) {
  const noms = [reunion.hippodrome && reunion.hippodrome.libelleCourt, reunion.hippodrome && reunion.hippodrome.libelleLong].filter(Boolean);
  for (const n of noms) { const h = hippos.find((x) => cle(x.pmu || x.nom) === cle(n)); if (h) return h; }
  let best = null, ecart = 99;
  for (const n of noms) for (const h of hippos) {
    if (!memeHippo(h.pmu || h.nom, n)) continue;
    const e = Math.abs(norm(h.pmu || h.nom).length - norm(n).length);
    if (e < ecart) { ecart = e; best = h; }
  }
  return best;
}

const DISC = { ATTELE: 'Trot attelé', MONTE: 'Trot monté', PLAT: 'Plat', HAIE: 'Haies', STEEPLECHASE: 'Steeple-chase', CROSS: 'Cross' };

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ erreur: 'Base absente.' }, 503);
  const db = env.DB;
  await initDb(db); await preparer(db);
  let hippos = [];
  try { hippos = (await (await env.ASSETS.fetch(new URL('/data/hippodromes.json', request.url))).json()).hippodromes || []; } catch (e) { return json({ erreur: 'Liste des hippodromes indisponible.' }, 502); }
  const seul = String(new URL(request.url).searchParams.get('id') || '').replace(/[^a-z0-9-]/g, '');
  const par = {};
  for (let i = 0; i < JOURS; i++) {
    const j = jourParis(i);
    let prog = null;
    try { prog = await cache(db, 'prog-' + j.pmu, i === 0 ? 600 : 3 * 3600, () => get(`${BASE}/${j.pmu}`)); } catch (e) { continue; }
    for (const r of (prog && prog.programme && prog.programme.reunions) || []) {
      if (r.pays && r.pays.code && r.pays.code !== 'FRA') continue;
      const h = associer(hippos, r);
      if (!h || (seul && h.id !== seul)) continue;
      const cs = r.courses || [];
      const heures = cs.map((c) => Number(c.heureDepart) || 0).filter(Boolean);
      const disc = [...new Set(cs.map((c) => DISC[c.discipline] || '').filter(Boolean))];
      (par[h.id] = par[h.id] || []).push({ date: j.fr, r: r.numOfficiel, courses: cs.length, premiere: heures.length ? Math.min(...heures) : null, disciplines: disc });
    }
  }
  return json({ par });
}
