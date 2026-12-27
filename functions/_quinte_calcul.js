// Outil Quinté téléphone (27/12/2026) : même calcul que le fichier de Bruno,
// sans le fichier. Poids lus dans son classeur (Config TCR / Config Algo,
// Stats Colonnes, Fréquence Présence, Analyse Classement du 25/12/2026) et
// vérifiés sur sa course du 26/12/2026 : TCR et ALGO retombent exactement sur
// les scores de son fichier. Privé : Administration seulement, rien en public.
import { recalculerQuinte } from './_quinte.js';

const nums = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 30);
const uniq = (a) => [...new Set(a)];
const pos = (l, h) => { const i = l.indexOf(h); return i < 0 ? 0 : i + 1; };
const triStable = (arr) => arr.map((x, i) => [x, i]).sort((a, b) => b[0].score - a[0].score || a[1] - b[1]).map((x) => x[0]);

// TCR (CalculerToutV2) : convergence A-D, positions A et C, croisements.
function calculerTCR(A, B, C, D) {
  const chevaux = uniq([...A, ...B, ...C, ...D]);
  const densite = chevaux.length <= 10 ? 1.2 : chevaux.length <= 13 ? 1 : 0.85;
  const out = chevaux.map((h) => {
    const pa = pos(A, h), pb = pos(B, h), pc = pos(C, h), pd = pos(D, h);
    const nl = [pa, pb, pc, pd].filter(Boolean).length;
    let s = nl >= 4 ? 4 : nl === 3 ? 3 : nl === 2 ? 2 : 0.8;
    if (pa) s += pa === 1 ? 5 : pa === 2 ? 2.5 : pa <= 4 ? 1.5 : 0.5;
    if (pc) s += pc === 1 ? 3.5 : pc === 2 ? 1.8 : pc <= 4 ? 1 : 0.3;
    if (A[0] && A[0] === C[0] && h === A[0]) s += 4;
    if (pa && pb) s += (pa === 1 ? 3.5 : pa === 2 ? 1.5 : 0.8) * 0.5;
    if (pc && pd) s += 1 * 0.5;
    if (pb) s += (pb === 1 ? 1 : pb <= 3 ? 0.5 : 0) * 0.5;
    if (pd) s += (pd === 1 ? 0.5 : pd <= 3 ? 0.25 : 0) * 0.5;
    return { n: h, score: Math.round(s * densite * 100) / 100 };
  });
  return triStable(out);
}

// ALGO indépendant v5 (GenererAlgorithme) : Stats Colonnes + Fréquence
// Présence + Analyse Classement sur A-D, Pondéré en 5e ligne.
const STC = [80.3, 82.2, 81.1, 78.4, 80.7, 73.9, 70.8, 71.6];
const FP = [54.5, 45.5, 35.2, 27.3, 25.8, 22.3, 15.5, 18.6];
const AC = [29.5, 17.0, 11.4, 10.2, 9.1, 0, 0, 0];
function calculerALGO(A, B, C, D, P) {
  const lignes = [A, B, C, D, P];
  const chevaux = uniq(lignes.flat());
  const out = chevaux.map((h) => {
    const ps = lignes.map((l) => pos(l, h));
    const rg = ps[0];
    let s = 0, nl = 0;
    ps.forEach((p, i) => {
      if (!p) return;
      nl++;
      if (i < 4) s += STC[p - 1] + (rg ? FP[rg - 1] * 0.45 + AC[rg - 1] * 0.1 : 0);
      else s += [90, 80, 70, 60, 50, 40, 30, 20][p - 1];
    });
    s *= nl >= 3 ? 1.1 : nl === 2 ? 1 : 0.75;
    return { n: h, score: Math.round(s * 10) / 10, lignes: nl };
  });
  return triStable(out).slice(0, 16);
}

// Synthèse combinée (CalculerScoreSynthese) : TCR, ALGO, Pondéré, Perso, cote.
function syntheseCombinee(tcr, algo, pondere, perso, cotes, partants, nonPartants) {
  const score = new Map();
  const ajouter = (liste, poids) => {
    const l = liste.filter((n) => !nonPartants.includes(n));
    l.forEach((n, i) => score.set(n, (score.get(n) || 0) + ((l.length - i) / l.length) * poids));
  };
  ajouter(tcr.slice(0, 12).map((x) => x.n), 0.2);
  ajouter(algo.map((x) => x.n), 0.15);
  ajouter(pondere.slice(0, 8), 0.2);
  ajouter(perso.slice(0, 8), 0.2);
  const cotesOk = cotes.filter((c) => c.cote > 0 && !nonPartants.includes(c.n) && (!partants || c.n <= partants));
  if (cotesOk.length) {
    const min = Math.min(...cotesOk.map((c) => c.cote));
    for (const c of cotesOk) score.set(c.n, (score.get(c.n) || 0) + (min / c.cote) * 0.25);
  }
  const ordre = [...score.keys()].sort((a, b) => a - b)
    .map((n) => ({ n, score: Math.round(score.get(n) * 1000) / 1000 }));
  return triStable(ordre);
}

// Entrée téléphone -> même forme que le Quinté lu dans le fichier (quinte.js).
export function calculerQuinteTelephone(entree) {
  const e = entree || {};
  const date = String(e.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Choisis la date de la course.');
  const A = nums(e.A).slice(0, 8), B = nums(e.B).slice(0, 8), C = nums(e.C).slice(0, 8), D = nums(e.D).slice(0, 8);
  if (A.length < 4 || C.length < 4) throw new Error('Remplis au moins les lignes A et C (4 numéros chacune).');
  const pondere = uniq(nums(e.pondere)).slice(0, 8);
  const perso = uniq(nums(e.perso)).slice(0, 8);
  const partants = Number.isInteger(+e.partants) && +e.partants >= 4 && +e.partants <= 30 ? +e.partants : null;
  const nonPartants = uniq(nums(e.nonPartants));
  const cotesDe = (a) => (Array.isArray(a) ? a : [])
    .map((c) => ({ n: +c.n, cote: Number(String(c.cote).replace(',', '.')) }))
    .filter((c) => Number.isInteger(c.n) && c.n >= 1 && c.n <= 30 && c.cote > 0);
  const cotes = cotesDe(e.cotes), cotesMidi = cotesDe(e.cotesMidi);

  const tcr = calculerTCR(A, B, C, D);
  const algo = calculerALGO(A, B, C, D, pondere);
  const tcr7 = tcr.slice(0, 7).map((x) => x.n);
  const algoNums = algo.map((x) => x.n);
  const basique = tcr7.filter((n) => algoNums.includes(n));
  const agressive = [
    ...tcr7.map((n) => ({ n, source: algoNums.includes(n) ? 'Consensus' : 'TCR seul' })),
    ...algoNums.filter((n) => !tcr7.includes(n)).map((n) => ({ n, source: 'Algo seul' })),
  ];
  const combinee = syntheseCombinee(tcr, algo, pondere, perso,
    cotesMidi.length ? cotesMidi : cotes, partants, nonPartants);

  const d = {
    date: date.split('-').reverse().join('/'),
    discipline: String(e.discipline || 'Trot').slice(0, 30),
    partants,
    lignes: { A, B, C, D },
    pondere,
    synthese: tcr.slice(0, 8).map((x) => x.n),
    perso,
    arrivee: [],
    rapports: {},
    approches: {
      TCR: { selection: tcr.slice(0, 12).map((x) => x.n) },
      ALGO: { selection: algoNums },
      ...(perso.length ? { PERSO: { selection: perso } } : {}),
    },
    cotes,
    source: 'telephone',
    calcul: { tcr, algo, basique, agressive, combinee, nonPartants, cotesMidi },
  };
  recalculerQuinte(d); // citations, signal, croisements, Rang+4
  return d;
}

// Courses saisies au téléphone, gardées en privé jusqu'à la synchronisation
// du fichier maître (export) : le fichier de Bruno reste le maître.
export async function initQuinteTelephone(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS quinte_telephone (date TEXT PRIMARY KEY,
    data TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'enregistre',
    maj TEXT NOT NULL DEFAULT (datetime('now')))`).run();
}
export async function enregistrerQuinteTelephone(db, iso, d, etat) {
  await initQuinteTelephone(db);
  await db.prepare(`INSERT INTO quinte_telephone (date, data, etat, maj) VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(date) DO UPDATE SET data = excluded.data, etat = excluded.etat, maj = excluded.maj`)
    .bind(iso, JSON.stringify(d), etat || 'enregistre').run();
}
export async function listerQuinteTelephone(db) {
  await initQuinteTelephone(db);
  const rows = ((await db.prepare('SELECT date, data, etat, maj FROM quinte_telephone ORDER BY date DESC LIMIT 60').all()).results) || [];
  return rows.map((r) => ({ date: r.date, etat: r.etat, maj: r.maj, d: JSON.parse(r.data) }));
}
