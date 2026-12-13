import { statsCourseFr } from './_stats_partants.js';

// Banc d'essai (13/12/2026) : les TRIS de l'outil « Stats des partants » (Victoires, Placés, V + P, Courses, ⏱ Chrono),
// filtre « Toutes ses courses ». Pour chaque course : les 5 premiers de chaque tri (non-partants écartés), puis à l'arrivée
// le trio dans les 4 et dans les 5 premiers. Les stats d'un cheval ne comptent que ses courses AVANT le jour de la course
// (statsCourseFr) : on peut donc rejouer les jours passés sans connaître le résultat.
export const TRIS = [['v', 'Victoires'], ['p', 'Placés'], ['vp', 'V + P'], ['c', 'Courses'], ['rk', '⏱ Chrono']];

let _pret = false;
export async function prepTris(db) {
  if (_pret) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS tri_courses (jour TEXT NOT NULL, r INTEGER NOT NULL, c INTEGER NOT NULL, hippo TEXT, type TEXT,
    tris TEXT, arrivee TEXT, raps TEXT, PRIMARY KEY (jour, r, c))`).run();
  _pret = true;
}

function valeur(s, t) {
  const x = s && s.tout; if (!x) return t === 'rk' ? -1e12 : -1;
  if (t === 'rk') return x.rk ? -x.rk : -1e11;
  return t === 'v' ? x.v : t === 'p' ? x.p : t === 'vp' ? x.v + x.p : x.c;
}

// les 5 premiers de chaque tri ; np = numéros non-partants à écarter
export async function calculerTris(db, jour, r, c, np = []) {
  const S = await statsCourseFr(db, jour, r, c);
  const nums = Object.keys((S && S.chevaux) || {}).map(Number).filter((n) => n > 0 && !np.includes(n));
  if (nums.length < 4) return null;
  const out = {};
  for (const [t] of TRIS) out[t] = nums.slice().sort((a, b) => valeur(S.chevaux[b], t) - valeur(S.chevaux[a], t) || a - b).slice(0, 5);
  return out;
}

// rapports utiles (pour 1 €) : Trio, sinon Tiercé désordre (courses Quinté+, Pick 5…)
export function rapportsUtiles(raps) {
  const L = Array.isArray(raps) ? raps : [];
  const trio = L.find((x) => /^Trio$/i.test(x.nom || '') || /^Trio\b(?!.*ordre)/i.test(x.nom || ''));
  const td = L.find((x) => /^Tiercé désordre/i.test(x.nom || ''));
  return { trio: trio ? +trio.euros : null, tierceD: td ? +td.euros : null };
}

// résultat d'un tri : trio dans les 4 / dans les 5 premiers ; gain d'un trio combiné à 1 € (4 → 4 €, 5 → 10 €)
export function resultatTri(L, arr, R) {
  const a3 = (arr || []).slice(0, 3); if (a3.length < 3) return null;
  const en = (n) => a3.every((h) => L.slice(0, n).includes(h));
  const rap = R.trio !== null && R.trio !== undefined ? R.trio : R.tierceD;
  return { en4: en(4), en5: en(5), rap, jeu: R.trio !== null && R.trio !== undefined ? 'Trio' : 'Tiercé désordre' };
}

// Mini synthèse des stats (13/12/2026) : chaque tri donne 5 points à son 1er, 4 au 2e… 1 au 5e ; on additionne les 5 tris
// (Victoires, Placés, V + P, Courses, Chrono) et on garde les 5 meilleurs (à égalité : cité par plus de tris, puis n° le plus petit)
export function syntheseStats(tris) {
  const pts = new Map(), nb = new Map();
  for (const [t] of TRIS) (tris[t] || []).forEach((n, i) => { pts.set(n, (pts.get(n) || 0) + 5 - i); nb.set(n, (nb.get(n) || 0) + 1); });
  return [...pts.keys()].sort((a, b) => pts.get(b) - pts.get(a) || nb.get(b) - nb.get(a) || a - b).slice(0, 5);
}
