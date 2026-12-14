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
  // 14/12/2026 : discipline de la course (trot, plat, obstacle) pour les bilans par type de course
  try { await db.prepare('ALTER TABLE tri_courses ADD COLUMN disc TEXT').run(); } catch (e) { /* déjà là */ }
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

// 14/12/2026 : type de course d'après la discipline du PMU
export function groupeDisc(d) {
  d = String(d || '').toUpperCase();
  if (/ATTELE|MONTE/.test(d)) return 'trot';
  if (/PLAT/.test(d)) return 'plat';
  if (/HAIE|STEEPLE|CROSS/.test(d)) return 'obstacle';
  return '';
}
// Synthèse globale (14/12/2026) : synthèse du site et synthèse des stats ; dans chacune le 1er a 8 points, le 2e 7… ;
// on additionne et on garde les 8 meilleurs (à égalité : rang dans la synthèse du site, puis dans celle des stats)
export function syntheseGlobale(site, stats) {
  const pts = new Map(), rs = new Map(), rt = new Map();
  (site || []).slice(0, 8).forEach((n, i) => { pts.set(n, (pts.get(n) || 0) + 8 - i); rs.set(n, i); });
  (stats || []).slice(0, 8).forEach((n, i) => { pts.set(n, (pts.get(n) || 0) + 8 - i); rt.set(n, i); });
  const r = (m, n) => (m.has(n) ? m.get(n) : 99);
  return [...pts.keys()].sort((a, b) => pts.get(b) - pts.get(a) || r(rs, a) - r(rs, b) || r(rt, a) - r(rt, b)).slice(0, 8);
}
// Multi en 5 (les 4 premiers dans les 5 premiers de la liste, 3 €) et le 1er de la liste en simple (1 € gagnant + 1 € placé)
// raps = rapports pour 1 € ({ nom, euros, comb }) ; un jeu gagnant dont le rapport manque est « en attente », jamais perdu
export function resultatsPlus(L, arr, raps, nb) {
  const R = Array.isArray(raps) ? raps : [], A = (arr || []).map(Number);
  const out = {};
  if (A.length >= 4) {
    const ok = A.slice(0, 4).every((h) => L.slice(0, 5).includes(h));
    const m = R.find((x) => x.nom === 'Multi en 5') || R.find((x) => x.nom === 'Mini Multi en 5');
    out.multi = { ok, gain: ok ? (m ? Math.round(m.euros * 3 * 100) / 100 : null) : 0 };
  }
  const h = L[0];
  if (h && A.length >= 2) {
    const places = nb && nb < 8 ? 2 : 3, rang = A.indexOf(h) + 1;
    const g = rang === 1, p = rang > 0 && rang <= places;
    const rg = R.find((x) => x.nom === 'Gagnant'), rp = R.find((x) => x.nom === 'Placé ' + h);
    const gg = g ? (rg ? rg.euros : null) : 0, gp = p ? (rp ? rp.euros : null) : 0;
    out.simple = { g, p, gain: gg === null || gp === null ? null : Math.round((gg + gp) * 100) / 100 };
  }
  // 14/12/2026 : couplés gagnant et placé en 3, 4 et 5 chevaux (premiers de la ligne joués en combiné, 2 € la paire,
  // rapports pour 1 €) ; courses de 7 partants ou moins (couplé ordre seulement au PMU) : pas comptées
  const sansCP = (nb && nb < 8) || (R.some((x) => /^Couplé ordre/i.test(x.nom || '')) && !R.some((x) => /^Couplé gagnant/i.test(x.nom || '')));
  if (A.length >= 3 && !sansCP) {
    out.cpl = {};
    const CG = R.filter((x) => /^Couplé gagnant/i.test(x.nom || '') && Array.isArray(x.comb) && x.comb.length >= 2);
    const CP = R.filter((x) => /^Couplé placé/i.test(x.nom || '')).map((x) => ({ e: x.euros, c: ((x.nom || '').match(/(\d+)\D+(\d+)\s*$/) || []).slice(1).map(Number) })).filter((x) => x.c.length === 2);
    for (const n of [3, 4, 5]) {
      const T = L.slice(0, n).map(Number); if (T.length < n) continue;
      const dans = (a, b) => T.includes(+a) && T.includes(+b);
      let g = 0;
      if (CG.length) { for (const x of CG) if (dans(x.comb[0], x.comb[1])) g += x.euros * 2; }
      else if (dans(A[0], A[1])) g = null;
      let p = 0, pn = 0;
      if (CP.length) { for (const x of CP) if (dans(x.c[0], x.c[1])) { pn++; p += x.e * 2; } }
      else { const t3 = A.slice(0, 3); for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (dans(t3[i], t3[j])) pn++; if (pn) p = null; }
      out.cpl[n] = { g: g === null ? null : Math.round(g * 100) / 100, gok: g === null || g > 0, p: p === null ? null : Math.round(p * 100) / 100, pn };
    }
  }
  return out;
}
