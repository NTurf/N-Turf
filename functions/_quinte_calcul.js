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
  const fr = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
  const out = chevaux.map((h) => {
    const ps = lignes.map((l) => pos(l, h));
    const rg = ps[0];
    let s = 0, nl = 0;
    const detail = [];
    ps.forEach((p, i) => {
      if (!p) return;
      nl++;
      if (i < 4) {
        s += STC[p - 1] + (rg ? FP[rg - 1] * 0.45 + AC[rg - 1] * 0.1 : 0);
        detail.push('L' + (i + 1) + 'C' + p + '(Col=' + Math.round(STC[p - 1]) +
          ' FP=' + fr(rg ? FP[rg - 1] * 0.45 : 0) + ' AC=' + fr(rg ? AC[rg - 1] * 0.1 : 0) + ')');
      } else {
        const pts = [90, 80, 70, 60, 50, 40, 30, 20][p - 1];
        s += pts;
        detail.push('L5-Pondere(rang' + p + '=' + pts + ')');
      }
    });
    s *= nl >= 3 ? 1.1 : nl === 2 ? 1 : 0.75;
    detail.push('[' + nl + 'L' + (nl >= 3 ? '+10%' : nl === 2 ? '+0%' : '-25%') + ']');
    return { n: h, score: Math.round(s * 10) / 10, lignes: nl, detail: detail.join(' ') };
  });
  return triStable(out).slice(0, 16);
}

// Classement commun du fichier (feuille « 5 Tickets ») : TCR 8 + ALGO 8 +
// PERSO 8 + tableau A-D (meilleur rang), plus de sources d'abord, puis
// meilleur rang moyen. Même règle que le ticket test du site.
export function classementCommunQuinte(d) {
  const positions = new Map();
  const ajoute = (h, r) => {
    h = +h;
    if (!(h > 0)) return;
    if (!positions.has(h)) positions.set(h, []);
    positions.get(h).push(r);
  };
  const ap = (d && d.approches) || {};
  for (const liste of [(ap.TCR && ap.TCR.selection) || [], (ap.ALGO && ap.ALGO.selection) || [], (d && d.perso) || []]) {
    const vu = new Set(); let r = 0;
    for (const h of liste) {
      if (r >= 8) break;
      if (vu.has(+h) || !(+h > 0)) continue;
      vu.add(+h); r++; ajoute(h, r);
    }
  }
  const tableau = new Map();
  for (const k of ['A', 'B', 'C', 'D']) {
    const vu = [];
    for (const h of ((d && d.lignes && d.lignes[k]) || [])) if (+h > 0 && !vu.includes(+h)) vu.push(+h);
    vu.forEach((h, i) => { if (!tableau.has(h) || i + 1 < tableau.get(h)) tableau.set(h, i + 1); });
  }
  for (const [h, r] of tableau) ajoute(h, r);
  return [...positions.keys()]
    .map((h, i) => ({ h, i, n: positions.get(h).length,
      m: positions.get(h).reduce((s, x) => s + x, 0) / positions.get(h).length }))
    .sort((a, b) => b.n - a.n || a.m - b.m || a.i - b.i)
    .map((x) => x.h);
}

// Les 5 tickets du fichier, règle fixe du 12/12/2026, depuis le classement commun.
export function cinqTicketsQuinte(d) {
  const commun = classementCommunQuinte(d);
  const c = commun.slice(0, 9);
  const txt = (a) => a.filter(Boolean).join('-');
  return {
    commun,
    tickets: [
      { jeu: 'Tierce ORDRE champ libre',
        chevaux: '1er : ' + txt(c.slice(0, 2)) + '  /  2e : ' + txt(c.slice(0, 4)) + '  /  3e : ' + txt(c.slice(0, 6)),
        combinaisons: 24, mise: '24,00 EUR' },
      { jeu: 'Tierce illogique (combine)',
        chevaux: 'Base ' + (c[0] || '') + '  +  ' + txt(c.slice(4, 8)),
        combinaisons: 6, mise: '6,00 EUR' },
      { jeu: 'Multi en 4 joue avec 6 chevaux', chevaux: txt(c.slice(0, 6)), combinaisons: 15, mise: '45,00 EUR' },
      { jeu: 'Quarte combine (5 chevaux)', chevaux: txt(c.slice(0, 5)), combinaisons: 5, mise: '7,50 EUR' },
      { jeu: 'Quinte combine (6 chevaux)',
        chevaux: txt([...c.slice(0, 4), c[6], c[8]]), combinaisons: 6, mise: '12,00 EUR' },
    ],
    total: '94,50 EUR',
  };
}

// Complète une saisie du site avec le calcul du fichier si elle ne l'a pas
// encore (ancienne saisie, saisie publiée, archive relue) : TCR, ALGO,
// synthèse, basique/agressive/combinée. Les lignes saisies ne changent pas.
export function completerCalculQuinte(d) {
  if (!d || !d.lignes || !nums(d.lignes.A).length || !nums(d.lignes.C).length) return d;
  if (d.calcul && d.calcul.tcr && d.calcul.algo && d.calcul.combinee) return d;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date
    : String(d.date || '').split('/').reverse().join('-');
  try {
    const calcule = calculerQuinteTelephone({
      date: iso, discipline: d.discipline, partants: d.partants,
      A: d.lignes.A, B: d.lignes.B, C: d.lignes.C, D: d.lignes.D,
      pondere: d.pondere, perso: d.perso, cotes: d.cotes,
      cotesMidi: (d.calcul && d.calcul.cotesMidi) || d.cotesMidi || [],
      nonPartants: (d.calcul && d.calcul.nonPartants) || d.nonPartants || [],
    });
    d.calcul = calcule.calcul;
    if (!d.approches || !d.approches.TCR || !d.approches.ALGO) d.approches = calcule.approches;
    if (!nums(d.synthese).length) d.synthese = calcule.synthese;
  } catch (e) { /* saisie incomplète : on rend ce qu'on a, sans inventer */ }
  return d;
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
  // Une semaine, un mois ou plus sans ordinateur : toutes les journées
  // saisies sur le site doivent revenir dans le fichier, pas seulement 60.
  const rows = ((await db.prepare('SELECT date, data, etat, maj FROM quinte_telephone ORDER BY date DESC LIMIT 1000').all()).results) || [];
  return rows.map((r) => ({ date: r.date, etat: r.etat, maj: r.maj, d: JSON.parse(r.data) }));
}
