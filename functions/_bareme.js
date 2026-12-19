// Barème de la course (17/12/2026) — essai privé du Banc d'essai.
// Bruno publie dans la Vitrine son « papier » d'une course (jeu « Barème de la course », type BAR) : ses chevaux dans
// son ordre de priorité. Rôles d'après l'ordre : 2 bases, 2 chances, 2 associés, le reste outsiders de fond de rang ;
// les chevaux non cités en rouge.
// Le Banc d'essai le croise avec son fichier N-Turf (synthèse du course par course) et les stats du site (synthèse des
// 5 tris) : 5 points au papier, 4 au fichier, 1 aux stats. Après l'arrivée, chaque liste (papier seul, fichier seul,
// stats seules, barème) est comptée aux vrais rapports PMU : 1er de la liste en simple 1 € gagnant + 1 € placé,
// Multi en 5 (3 €), et en nombre de fois : gagnant dans les 2 premiers, 3 premiers de l'arrivée dans les 6 premiers.

// 17/12/2026 (suite) : ajout du « Projet d'études · 5 dernières perfs » (2 points) et de la synthèse des membres
// (1 point, seulement quand au moins 5 membres ont joué la course)
// 17/12/2026 (suite) : cote du moment (2 points), relevée par le Banc jusqu'au départ
// 19/12/2026 (soir) : sur les 47 premières courses, la synthèse croisée faisait moins bien que la synthèse du site seule
// (8 gagnants en tête contre 11, 3 premiers dans les 6 : 14 contre 17) ; seules la synthèse du site et la cote du moment
// tenaient. Décision de Bruno : on ne compte plus qu'elles deux ; papier, perfs, stats et membres restent affichés
// (Les sources) sans changer le classement. Bilan à refaire après une semaine.
export const POIDS = { papier: 0, fichier: 4, perfs: 0, cote: 2, stats: 0, membres: 0 };
export const SOURCES = ['papier', 'fichier', 'perfs', 'cote', 'stats', 'membres'];
export const MIN_MEMBRES = 5;
export const ROLES = [
  { k: 'base', lib: 'Bases', coul: '#1b8a3a', txt: '#fff' },
  { k: 'chance', lib: 'Chances', coul: '#7cc142', txt: '#173404' },
  { k: 'assoc', lib: 'Associés', coul: '#e0b800', txt: '#412402' },
  { k: 'out', lib: 'Outsiders de fond de rang', coul: '#f08a24', txt: '#4A1B0C' },
  { k: 'non', lib: 'Non cités', coul: '#d7263d', txt: '#fff' },
];
// rôle d'un rang (0 = premier cité) ; -1 = non cité
export function roleDe(i) { return i < 0 ? 4 : i < 2 ? 0 : i < 4 ? 1 : i < 6 ? 2 : 3; }

let _pret = false;
export async function prepBareme(db) {
  if (_pret) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS bar_res (jour TEXT NOT NULL, r INTEGER NOT NULL, c INTEGER NOT NULL, hippo TEXT, listes TEXT, arrivee TEXT, res TEXT, PRIMARY KEY (jour, r, c))').run();
  _pret = true;
}

// le barème : chaque liste donne au cheval de rang i (sur n) une part (n - i) / n de ses points
// L = { papier, fichier, perfs, stats, membres } (listes ordonnées ; une liste vide ne compte pas)
export function bareme(L, partants) {
  const pts = new Map(), part = (X, poids) => { const n = X.length; X.forEach((h, i) => pts.set(h, (pts.get(h) || 0) + poids * (n - i) / n)); };
  for (const k of SOURCES) if (POIDS[k] > 0) part(L[k] || [], POIDS[k]);
  const r = (X, h) => { const i = (X || []).indexOf(h); return i < 0 ? 99 : i; };
  const ordre = [...pts.keys()].filter((h) => !partants.length || partants.includes(h))
    .sort((a, b) => pts.get(b) - pts.get(a) || r(L.fichier, a) - r(L.fichier, b) || r(L.cote, a) - r(L.cote, b) || a - b);
  // alerte « oublié ? » : non cité au papier, mais dans les 4 premiers du fichier et les 5 premiers des stats
  // ou des 5 dernières perfs
  const oublies = !(L.papier || []).length ? [] : partants.filter((h) => !(L.papier || []).includes(h) && r(L.fichier, h) < 4 && (r(L.stats, h) < 5 || r(L.perfs, h) < 5));
  // alerte « bien coté, mal classé » : dans les 4 premiers de la cote, mais 6e ou plus loin dans la synthèse
  const bienCote = (L.cote || []).slice(0, 4).filter((h) => r(ordre, h) >= 5);
  return { bienCote, ordre, points: Object.fromEntries([...pts].map(([h, p]) => [h, Math.round(p * 100) / 100])), oublies };
}

// résultat d'une liste à l'arrivée ; raps = rapports PMU pour 1 € (lireRapports) ; nb = partants
// un jeu gagnant dont le rapport manque est « en attente » (gain null), jamais perdu
export function resultatListe(L, arr, raps, nb) {
  const A = (arr || []).map(Number), R = Array.isArray(raps) ? raps : [];
  if (!L.length || A.length < 3) return null;
  const out = { g2: A[0] !== undefined && L.slice(0, 2).includes(A[0]), t6: A.slice(0, 3).every((h) => L.slice(0, 6).includes(h)) };
  const h = L[0], places = nb && nb < 8 ? 2 : 3, rang = A.indexOf(h) + 1;
  const g = rang === 1, p = rang > 0 && rang <= places;
  const rg = R.filter((x) => x.nom === 'Gagnant').find((x) => !x.comb || x.comb.includes(h)) || R.find((x) => x.nom === 'Gagnant');
  const rp = R.find((x) => x.nom === 'Placé ' + h);
  const gg = g ? (rg ? rg.euros : null) : 0, gp = p ? (rp ? rp.euros : null) : 0;
  out.simple = { g, p, mise: 2, gain: gg === null || gp === null ? null : Math.round((gg + gp) * 100) / 100 };
  if (A.length >= 4 && L.length >= 5) {
    const ok = A.slice(0, 4).every((x) => L.slice(0, 5).includes(x));
    const m = R.find((x) => /^Multi en 5$/i.test(x.nom || '')) || R.find((x) => /^Mini Multi en 5$/i.test(x.nom || ''));
    out.multi = { ok, mise: 3, gain: ok ? (m ? Math.round(m.euros * 3 * 100) / 100 : null) : 0 };
  }
  return out;
}

// bilans : pour chaque liste, nombre de courses, gagnant dans les 2 premiers, 3 premiers dans les 6, simple et Multi en euros
export function bilanBareme(rows) {
  const B = {};
  for (const k of [...SOURCES, 'bareme']) B[k] = { courses: 0, g2: 0, t6: 0, sMise: 0, sGain: 0, sG: 0, sP: 0, mJ: 0, mOk: 0, mMise: 0, mGain: 0, attente: 0 };
  for (const res of rows) for (const k of Object.keys(B)) {
    const x = res && res[k]; if (!x) continue;
    const b = B[k]; b.courses++; if (x.g2) b.g2++; if (x.t6) b.t6++;
    if (x.simple) { b.sMise += 2; if (x.simple.g) b.sG++; if (x.simple.p) b.sP++; if (x.simple.gain === null) b.attente++; else b.sGain += x.simple.gain; }
    if (x.multi) { b.mJ++; b.mMise += 3; if (x.multi.ok) b.mOk++; if (x.multi.gain === null) b.attente++; else b.mGain += x.multi.gain; }
  }
  for (const b of Object.values(B)) { b.sGain = Math.round(b.sGain * 100) / 100; b.mGain = Math.round(b.mGain * 100) / 100; }
  return B;
}
