// Fiches éditoriales des membres (cahier des charges du 30/11/2026, partie 1)
// Chaque membre publie ses sélections dans sa propre fiche, avec un en-tête de journal à son nom.
// Une publication = une course : plusieurs sélections (cheval du jour, simples, couplés, trio, multi,
// Tiercé, Quarté+, Quinté+, sélection libre) et une analyse facultative.
// Indépendant du jeu virtuel et des Pronos des membres (tables à part : fm_pubs, fm_profil).
// Bilan : 1 € par pari aux vrais rapports définitifs PMU, pour les jeux qui ont un rapport simple
// (cheval du jour = 1 € gagnant + 1 € placé). Tiercé, Quarté+, Quinté+ et sélections libres : résultat indiqué, sans mise.
// Règle n° 3 du site : une combinaison gagnante sans rapport n'est jamais comptée perdante (reste « en attente »).
import { BASE, cache, get, lireRapports, rapportsPick5 } from './_pmu.js';
import NTT from './_ntt.js';
import { isoVersPmu, coursePm } from './_pm.js';
import { courseInt } from './_jeu_int.js';
import { nettoyer } from './_fc.js';

export const TYPES_F = {
  CDJ: 'Cheval du jour', SGP: 'Simple gagnant et placé', SG: 'Simple gagnant', SP: 'Simple placé',
  CG: 'Couplé gagnant', CP: 'Couplé placé', DQ: '2 sur 4', TR: 'Trio', MU: 'Multi', TI: 'Tiercé', QU: 'Quarté+', QN: 'Quinté+', SEL: 'Sélection',
  // courses étrangères (programme ATG, 05/12/2026) : couplé dans l'ordre (Komb) et trio dans l'ordre (Trio suédois)
  CO: 'Couplé ordre', TO: 'Trio ordre',
  // 12/12/2026 : report GP sur GP (cheval de la course 1, gains reportés sur un cheval d'une course suivante de la même réunion), 4 € pour 1 €
  RGP: 'Report GP sur GP',
  // 14/12/2026 : ticket comme dans l'éditeur de Bruno (pari, formule, chevaux, associés, mise)
  TK: 'Ticket',
  // 17/12/2026 : barème de la course (le papier du pronostiqueur, ses chevaux dans son ordre, du vert au rouge), sans mise
  BAR: 'Barème de la course',
};
// nombre de chevaux : [minimum, maximum]
const NB = { RGP: [1, 1], CO: [2, 2], TO: [3, 3], CDJ: [1, 1], SGP: [1, 4], SG: [1, 4], SP: [1, 4], CG: [2, 4], CP: [2, 4], DQ: [2, 4], TR: [3, 5], MU: [4, 7], TI: [3, 8], QU: [4, 8], QN: [5, 8], SEL: [1, 8], BAR: [3, 20] };
// jeux qui n'existent pas au PMU sur les courses de 7 partants ou moins (seuls les jeux en ordre y sont proposés)
const PAS_PETITE = ['CG', 'CP', 'DQ', 'TR', 'MU', 'TI', 'QU', 'QN'];
// Spécialités qu'un pronostiqueur peut déclarer sur sa fiche (déclarées, à distinguer de ses statistiques réelles)
export const SPECIALITES = ['Trot attelé', 'Trot monté', 'Plat', 'Obstacles', 'Simple', 'Couplé', '2 sur 4', 'Trio', 'Multi', 'Tiercé', 'Quarté+', 'Quinté+'];
// Jeux comptés en euros : 1 € par pari ; Tiercé, Quarté+, Quinté+ en combiné au tarif de base PMU
// (1 € / 1,50 € / 2 € la combinaison, vrais rapports, bonus compris) depuis le 04/12/2026
export const EN_EUROS = ['TK', 'RGP', 'CDJ', 'SGP', 'SG', 'SP', 'CG', 'CP', 'DQ', 'TR', 'MU', 'TI', 'QU', 'QN', 'CO', 'TO'];
const NTT_PARI = { TI: 'Tiercé', QU: 'Quarté+', QN: 'Quinté+' };

let _pret = false;
export async function prepFiches(db) {
  if (_pret) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fm_pubs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, jour TEXT NOT NULL, reunion INTEGER NOT NULL, course INTEGER NOT NULL,
      hippo TEXT, heure INTEGER, user_id INTEGER NOT NULL, sels TEXT NOT NULL, analyse TEXT,
      statut TEXT NOT NULL DEFAULT 'attente', mise REAL, gains REAL, detail TEXT, essai INTEGER,
      cree TEXT NOT NULL DEFAULT (datetime('now')), maj TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (jour, reunion, course, user_id))`),
    db.prepare('CREATE INDEX IF NOT EXISTS fm_jour ON fm_pubs (jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS fm_user ON fm_pubs (user_id, jour)'),
    db.prepare('CREATE INDEX IF NOT EXISTS fm_statut ON fm_pubs (statut, jour)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fm_profil (user_id INTEGER PRIMARY KEY, devise TEXT, maj TEXT)'),
    // 12/12/2026 : le mot du jour du pronostiqueur (une réunion ou toute la journée)
    db.prepare('CREATE TABLE IF NOT EXISTS fm_mots (user_id INTEGER NOT NULL, jour TEXT NOT NULL, reunion INTEGER, hippo TEXT, titre TEXT, texte TEXT, maj TEXT, PRIMARY KEY (user_id, jour))'),
  ]);
  // 12/12/2026 : thème de la fiche (couleur, encadrement, fond)
  try { await db.prepare('ALTER TABLE fm_profil ADD COLUMN theme TEXT').run(); } catch (e) { /* déjà là */ }
  // Vitrine des pronostiqueurs (04/12/2026) : spécialités déclarées par le pronostiqueur (la « devise » devient sa présentation)
  try { await db.prepare('ALTER TABLE fm_profil ADD COLUMN specialites TEXT').run(); } catch (e) { /* déjà là */ }
  // 04/12/2026 : Tiercé, Quarté+, Quinté+ (et 2 sur 4) comptés en euros : les publications déjà calculées qui en contiennent
  // sont recalculées une fois (elles repassent « en attente » et verifierFiches les refait)
  try {
    const f = await db.prepare("SELECT 1 AS o FROM pmu_cache WHERE cle = 'fm-recalc-20261204'").first();
    if (!f) {
      await db.batch([
        db.prepare(`UPDATE fm_pubs SET statut = 'attente', essai = NULL WHERE statut = 'calcule' AND (sels LIKE '%"t":"TI"%' OR sels LIKE '%"t":"QU"%' OR sels LIKE '%"t":"QN"%')`),
        db.prepare("INSERT INTO pmu_cache (cle, data, expire) VALUES ('fm-recalc-20261204', '1', ?) ON CONFLICT(cle) DO NOTHING").bind(Date.now() + 3650 * 86400000),
      ]);
    }
  } catch (e) { /* pmu_cache absente : on réessaiera */ }
  _pret = true;
}

// Contrôle d'une liste de sélections envoyée par la page. Renvoie { sels } ou { erreur }
// Jeux proposés selon le pays : France = PMU ; étranger = paris ATG (simple gagnant/placé, couplé, couplé ordre, trio ordre)
export const JEUX_FR = ['TK', 'RGP', 'CDJ', 'SGP', 'SG', 'SP', 'CG', 'CP', 'DQ', 'TR', 'MU', 'TI', 'QU', 'QN', 'SEL', 'BAR'];
export const JEUX_INT = ['CDJ', 'SGP', 'SG', 'SP', 'CG', 'CO', 'TO', 'SEL'];
// Courses étrangères : la réunion est codée pays × 1000 + numéro de l'hippodrome chez ATG (ex. Suède, Åby n° 6 → 1006)
export const PAYS_CODE = { SE: 1, FI: 2, NO: 3, DK: 4 };
export const paysDeR = (R) => Object.keys(PAYS_CODE).find((k) => PAYS_CODE[k] === Math.floor(+R / 1000)) || null;
export const ridDe = (jour, R, C) => `${jour}_${+R % 1000}_${+C}`;
export function controler(brut, partants, etranger) {
  const L = Array.isArray(brut) ? brut : [];
  if (!L.length) return { erreur: 'Ajoute au moins une sélection.' };
  if (L.length > 12) return { erreur: '12 sélections au maximum par course.' };
  const ok = new Set(partants.filter((p) => !p.np).map((p) => p.n));
  const nb = ok.size, petite = nb > 0 && nb <= 7;
  const out = [];
  for (const s of L) {
    const t = s && s.t;
    if (!TYPES_F[t]) return { erreur: 'Type de jeu inconnu.' };
    if (t === 'TK' && !etranger) {
      const k = s.tk || {}, N = (v) => { const n = parseInt(v, 10); return n > 0 && n < 100 ? n : 0; }, Lh = (a) => [...new Set((Array.isArray(a) ? a : []).map(N).filter(Boolean))];
      if (!NTT.PARIS[k.pari] || NTT.PARIS[k.pari].ancien || !NTT.FORMULES[k.formule]) return { erreur: 'Ticket : pari ou formule inconnu.' };
      const tk = { pari: k.pari, formule: k.formule, chevaux: Lh(k.chevaux), bases: Lh(k.bases), associes: Lh(k.associes),
        spec: Array.isArray(k.spec) ? k.spec.map((v) => (v === 'X' ? 'X' : N(v))).filter(Boolean).slice(0, 8) : undefined,
        places: Array.isArray(k.places) ? k.places.map((x) => (x === 'X' ? 'X' : Lh(x))).filter((x) => x === 'X' || x.length).slice(0, 8) : undefined,
        mise: Math.round(Math.max(0.1, Math.min(1000, Number(k.mise) || NTT.PARIS[k.pari].mise)) * 100) / 100 };
      const tous = [...tk.chevaux, ...tk.bases, ...tk.associes, ...(tk.spec || []).filter((v) => v !== 'X'), ...(tk.places || []).flatMap((x) => (x === 'X' ? [] : x))];
      const faux = [...new Set(tous)].filter((n) => !ok.has(n));
      if (faux.length) return { erreur: `Le ${faux.join(', ')} ${faux.length > 1 ? 'ne sont pas partants' : "n'est pas partant"} dans cette course.` };
      const nbc = NTT.combinaisons(tk, nb);
      if (!nbc) return { erreur: 'Ticket : aucune combinaison, vérifie les chevaux et la formule.' };
      if (nbc * tk.mise > 5000) return { erreur: 'Ticket : plus de 5 000 €, réduis-le.' };
      const o = { t, ch: [...new Set(tous)], tk };
      const tx = String((s && s.txt) || '');
      if (tx.replace(/<[^>]*>|&nbsp;|\s/g, '')) o.txt = /<[a-z]/i.test(tx) ? nettoyer(tx, 3000) : tx.replace(/[<>]/g, '').slice(0, 3000);
      if (s && [1, 2, 3, 4, 5].includes(+s.conf)) o.conf = +s.conf; // 17/12/2026 : indice de confiance 1 à 5
      out.push(o); continue;
    }
    if (!(etranger ? JEUX_INT : JEUX_FR).includes(t)) return { erreur: `${TYPES_F[t]} : ce jeu n'est pas proposé sur ${etranger ? 'les courses étrangères' : 'les courses françaises'}.` };
    if (Array.isArray(etranger) && ['CG', 'CO', 'TO'].includes(t) && !etranger.includes(t)) return { erreur: `${TYPES_F[t]} : ce pari n'est pas organisé sur cette course.` };
    const ch = [];
    for (const v of Array.isArray(s.ch) ? s.ch : []) { const n = +v; if (n && !ch.includes(n)) ch.push(n); }
    const [a, b] = NB[t];
    if (ch.length < a || ch.length > b) return { erreur: `${TYPES_F[t]} : ${a === b ? a + ' cheval' : 'de ' + a + ' à ' + b + ' chevaux'}.` };
    const faux = ch.filter((n) => !ok.has(n));
    if (faux.length) return { erreur: `Le ${faux.join(', ')} ${faux.length > 1 ? 'ne sont pas partants' : "n'est pas partant"} dans cette course.` };
    if (!etranger && petite && PAS_PETITE.includes(t)) return { erreur: `${TYPES_F[t]} : ce jeu n'existe pas sur une course de ${nb} partants (7 ou moins : seuls les jeux en ordre existent au PMU).` };
    if (!etranger && t === 'SP' && nb > 0 && nb < 4) return { erreur: 'Pas de simple placé sur une course de moins de 4 partants.' };
    const o = { t, ch };
    // texte du pronostiqueur sur ce jeu (12/12/2026) : gras, italique, souligné, listes
    const tx = String((s && s.txt) || '');
    if (tx.replace(/<[^>]*>|&nbsp;|\s/g, '')) o.txt = /<[a-z]/i.test(tx) ? nettoyer(tx, 3000) : tx.replace(/[<>]/g, '').slice(0, 3000);
    if (s && [1, 2, 3, 4, 5].includes(+s.conf)) o.conf = +s.conf; // 17/12/2026 : indice de confiance 1 à 5
    // 14/12/2026 : cheval du jour et report au choix gagnant, placé ou gagnant-placé (j = 'G' | 'P' | 'GP')
    // report : aussi placé sur gagnant (PsG) et gagnant sur placé (GsP)
    if (t === 'CDJ' || t === 'RGP') o.j = (t === 'RGP' ? ['G', 'P', 'GP', 'PsG', 'GsP'] : ['G', 'P', 'GP']).includes(s.j) ? s.j : 'GP';
    if (t === 'RGP') { o.c2 = +s.c2 || 0; o.n2 = +s.n2 || 0; if (!o.c2 || !o.n2) return { erreur: 'Report : choisis la 2e course et son cheval.' }; }
    out.push(o);
  }
  if (out.filter((s) => s.t === 'CDJ').length > 1) return { erreur: 'Un seul cheval du jour.' };
  return { sels: out };
}

// ---------- Calcul des résultats ----------
function blocs(raw, re) {
  const L = (Array.isArray(raw) ? raw : []).filter((b) => b && re.test(String(b.typePari || '').replace(/^E_/, '')) && !b.rembourse);
  return L.find((b) => b.audience === 'NATIONAL') || L[0] || null;
}
const memes = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
function rapport(bloc, combo) {
  if (!bloc) return 0;
  for (const r of bloc.rapports || []) {
    const c = String(r.combinaison || '').split(/[-\s]+/).map(Number).filter(Boolean);
    if (c.length && memes(c, combo)) return (Number(r.dividendePourUnEuro) || 0) / 100;
  }
  return 0;
}
function combis(nums, k) {
  const out = [];
  const rec = (deb, cur) => { if (cur.length === k) { out.push(cur.slice()); return; } for (let i = deb; i < nums.length; i++) { cur.push(nums[i]); rec(i + 1, cur); cur.pop(); } };
  rec(0, []);
  return out;
}
// paris à 1 € d'une sélection (jeux à rapport simple)
function parisDe(s) {
  const P = [];
  if (s.t === 'CDJ' || s.t === 'SGP') s.ch.forEach((n) => { if (s.j !== 'P') P.push({ t: 'SG', c: [n] }); if (s.j !== 'G') P.push({ t: 'SP', c: [n] }); });
  if (s.t === 'SG' || s.t === 'SP') s.ch.forEach((n) => P.push({ t: s.t, c: [n] }));
  if (s.t === 'CG' || s.t === 'CP') combis(s.ch, 2).forEach((c) => P.push({ t: s.t, c }));
  if (s.t === 'DQ') combis(s.ch, 2).forEach((c) => P.push({ t: 'DQ', c }));
  if (s.t === 'TR') combis(s.ch, 3).forEach((c) => P.push({ t: 'TR', c }));
  if (s.t === 'MU') P.push({ t: 'MU', c: s.ch.slice() });
  return P;
}
// le pari est-il gagnant d'après l'arrivée (pour ne jamais compter perdant un pari gagnant dont le rapport manque)
function gagneArrivee(p, a, nb) {
  const places = nb >= 8 ? 3 : 2;
  if (p.t === 'SG') return a[0] === p.c[0];
  if (p.t === 'SP') return a.slice(0, places).includes(p.c[0]);
  if (p.t === 'CG') return a.length >= 2 && memes(p.c, a.slice(0, 2));
  if (p.t === 'CP') return a.length >= 3 && p.c.every((n) => a.slice(0, 3).includes(n));
  if (p.t === 'DQ') return a.length >= 4 && p.c.every((n) => a.slice(0, 4).includes(n));
  if (p.t === 'TR') return a.length >= 3 && memes(p.c, a.slice(0, 3));
  if (p.t === 'MU') return a.length >= 4 && a.slice(0, 4).every((n) => p.c.includes(n));
  return false;
}
// Tiercé / Quarté+ / Quinté+ / sélection : le résultat en clair, sans mise
function texteResultat(s, a) {
  // barème de la course : la place de chacun des 4 premiers dans le papier
  if (s.t === 'BAR') {
    if (a.length < 3) return { ok: false, txt: '' };
    const rang = (n) => { const i = s.ch.indexOf(n); return i < 0 ? 'non cité' : i === 0 ? 'ton 1er choix' : `ton ${i + 1}e choix`; };
    return { ok: s.ch.slice(0, 2).includes(a[0]), txt: a.slice(0, 4).map((n, i) => `${i + 1}${i ? 'e' : 'er'} : n° ${n} (${rang(n)})`).join(' · ') };
  }
  const k = { TI: 3, QU: 4, QN: 5 }[s.t];
  if (k) {
    const top = a.slice(0, k);
    if (top.length < k) return { ok: false, txt: '' };
    const dans = top.filter((n) => s.ch.includes(n)).length;
    if (dans < k) return { ok: false, txt: `${dans} des ${k} premiers dans ta sélection` };
    const idx = top.map((n) => s.ch.indexOf(n));
    const ordre = idx.every((v, i) => !i || v > idx[i - 1]);
    return { ok: true, txt: `${TYPES_F[s.t]} dans la sélection, ${ordre ? 'dans l\'ordre' : 'dans le désordre'}` };
  }
  const n4 = a.slice(0, 4).filter((n) => s.ch.includes(n)).length;
  return { ok: n4 > 0, txt: `${n4} cheva${n4 > 1 ? 'ux' : 'l'} dans les 4 premiers` };
}

// Évalue toutes les sélections d'une publication. Renvoie null tant qu'un rapport manque pour un pari gagnant.
// gagnant et placé pour 1 € d'un cheval, d'après les rapports définitifs ; null si un rapport manque alors qu'il est à l'arrivée
function gpDe(raw, n, arrivee, nb) {
  let g = 0, p = 0;
  for (const x of lireRapports(raw)) {
    if (x.nom === 'Gagnant' && (x.comb ? x.comb.includes(n) : arrivee[0] === n)) g = x.euros;
    const m = String(x.nom).match(/^Placé\s+(\d+)$/); if (m && +m[1] === n) p = x.euros;
  }
  const rang = arrivee.indexOf(n) + 1, places = nb >= 8 ? 3 : 2;
  if ((rang === 1 && !g) || (rang > 0 && rang <= places && !p && nb >= 4)) return null;
  return { g, p };
}
// Report : GP sur GP = 4 combinaisons à 1 € (G→G, G→P, P→G, P→P) ; gagnant sur gagnant ou placé sur placé = 1 combinaison à 1 €.
// Le 2e cheval non partant : ce qui est reporté est rendu.
function evaluerReport(s, raw, np, arrivee, nb, X) {
  const n1 = s.ch[0], j = s.j || 'GP', mise = j === 'GP' ? 4 : 1;
  // 1re course : gagnant (G, GsP), placé (P, PsG) ou les deux (GP) ; 2e course : gagnant (G, PsG), placé (P, GsP) ou les deux
  const v1 = (x) => j === 'G' || j === 'GsP' ? x.g : j === 'P' || j === 'PsG' ? x.p : x.g + x.p;
  const v2 = (x) => j === 'G' || j === 'PsG' ? x.g : j === 'P' || j === 'GsP' ? x.p : x.g + x.p;
  const lib1 = j === 'G' || j === 'GsP' ? 'gagnant' : 'placé', lib2 = j === 'G' || j === 'PsG' ? 'gagnant' : 'placé';
  if (np.includes(n1)) return { t: 'RGP', mise: 0, gains: 0, txt: 'Non partant : remboursé' };
  const a = gpDe(raw, n1, arrivee, nb); if (!a) return null;
  if (!v1(a)) return { t: 'RGP', mise, gains: 0, txt: `Le ${n1} n'est pas ${lib1} : rien à reporter` };
  const reporte = Math.round((j === 'GP' ? 2 : 1) * v1(a) * 100) / 100, b2 = X && X[s.c2];
  if (!b2 || !b2.raw) return null;
  if (b2.np.includes(s.n2)) return { t: 'RGP', mise, gains: reporte, ok: true, txt: `${reporte.toFixed(2).replace('.', ',')} € reportés, le ${s.n2} non partant : rendus` };
  const b = gpDe(b2.raw, s.n2, b2.arrivee, b2.nb); if (!b) return null;
  const g = Math.round(v1(a) * v2(b) * 100) / 100;
  return { t: 'RGP', mise, gains: g, ok: g > 0, txt: g > 0 ? `Report réussi : ${reporte.toFixed(2).replace('.', ',')} € reportés sur le ${s.n2}` : `${reporte.toFixed(2).replace('.', ',')} € reportés, le ${s.n2} n'est pas ${lib2}` };
}
export function evaluerPub(sels, raw, np, arrivee, nb, variantes, X) {
  const B = {
    SG: blocs(raw, /^SIMPLE_GAGNANT$/), SP: blocs(raw, /^SIMPLE_PLACE$/), CG: blocs(raw, /^COUPLE_GAGNANT$/),
    CP: blocs(raw, /^COUPLE_PLACE$/), DQ: blocs(raw, /^DEUX_SUR_QUATRE$/), TR: blocs(raw, /^TRIO$/), MU: blocs(raw, /^MULTI$|^E_MULTI$/),
  };
  let mise = 0, gains = 0, attente = false, raps = null;
  const detail = sels.map((s) => {
    if (s.t === 'RGP') { const e = evaluerReport(s, raw, np, arrivee, nb, X); if (!e) { attente = true; return { t: s.t }; } mise += e.mise; gains += e.gains; return e; }
    if (s.t === 'TK') {
      if (!raps) raps = lireRapports(raw).concat(rapportsPick5(raw).map((r) => ({ nom: 'Super Pick 5 ' + r.type, euros: r.euros, comb: r.comb })));
      const m = Math.round(NTT.cout(s.tk, nb) * 100) / 100, g = NTT.gains(s.tk, arrivee, raps, nb, np, variantes);
      if (!g || g.attente) { attente = true; return { t: s.t }; }
      mise += m; gains += g.gagne;
      return { t: s.t, mise: m, gains: Math.round(g.gagne * 100) / 100, ok: g.gagne > 0, lignes: g.detail || [] };
    }
    if (!EN_EUROS.includes(s.t)) return { t: s.t, ...texteResultat(s, arrivee) };
    // Tiercé, Quarté+, Quinté+ : le moteur des tickets du site (combiné, non-partants, bonus, dead-heat)
    if (NTT_PARI[s.t]) {
      if (!raps) raps = lireRapports(raw);
      const t = { pari: NTT_PARI[s.t], formule: 'combine', chevaux: s.ch.slice(), mise: NTT.PARIS[NTT_PARI[s.t]].mise };
      const m = Math.round(NTT.cout(t, nb) * 100) / 100, g = NTT.gains(t, arrivee, raps, nb, np, variantes);
      if (!g || g.attente) { attente = true; return { t: s.t }; }
      mise += m; gains += g.gagne;
      // joué en combiné : payé en désordre (règle de Bruno), donc pas de mention « dans l'ordre »
      const tr = texteResultat(s, arrivee); if (tr.ok) tr.txt = `${TYPES_F[s.t]} dans la sélection`;
      return { t: s.t, mise: m, gains: Math.round(g.gagne * 100) / 100, lignes: g.detail, ...tr };
    }
    let m = 0, g = 0;
    const P = parisDe(s).map((p) => {
      if (p.c.some((n) => np.includes(n))) return { t: p.t, c: p.c, r: 0, np: 1 };
      let r;
      if (p.t === 'MU') {
        const lib = new RegExp('en\\s*' + p.c.length + '$', 'i');
        const bloc = B.MU && (B.MU.rapports || []).find((x) => lib.test(String(x.libelle || '').trim()));
        r = gagneArrivee(p, arrivee, nb) && bloc ? (Number(bloc.dividendePourUnEuro) || 0) / 100 : 0;
      } else r = rapport(B[p.t], p.c);
      // 2 sur 4 : si le PMU ne détaille pas les paires, son rapport unique
      if (p.t === 'DQ' && !r && gagneArrivee(p, arrivee, nb) && B.DQ && (B.DQ.rapports || [])[0]) r = (Number(B.DQ.rapports[0].dividendePourUnEuro) || 0) / 100;
      if (!r && gagneArrivee(p, arrivee, nb)) attente = true;
      m += 1; g += r;
      return { t: p.t, c: p.c, r: Math.round(r * 100) / 100 };
    });
    mise += m; gains += g;
    return { t: s.t, mise: m, gains: Math.round(g * 100) / 100, paris: P };
  });
  if (attente) return null;
  return { mise, gains: Math.round(gains * 100) / 100, detail };
}

// Calcule les publications en attente dont la course est courue (quelques courses à chaque appel)
export async function verifierFiches(db, max = 5) {
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }), now = Date.now();
  const r = await db.prepare(`SELECT jour, reunion, course, MIN(COALESCE(essai, 0)) AS e FROM fm_pubs WHERE statut = 'attente' AND jour <= ?
    AND (heure IS NULL OR heure < ?) GROUP BY jour, reunion, course HAVING e < ? ORDER BY e, jour LIMIT ?`).bind(auj, now, now - 120000, max).all();
  for (const x of r.results || []) {
    await db.prepare("UPDATE fm_pubs SET essai = ? WHERE jour = ? AND reunion = ? AND course = ? AND statut = 'attente'").bind(now, x.jour, x.reunion, x.course).run();
    try { if (x.reunion >= 1000) await calculerCourseInt(db, x.jour, x.reunion, x.course); else await calculerCourse(db, x.jour, x.reunion, x.course); } catch (e) { /* on réessaiera */ }
  }
}
export async function calculerCourse(db, jour, R, C) {
  const info = await coursePm(db, jour, R, C);
  if (!info || !(info.arrivee || []).length) return info;
  const d = isoVersPmu(jour);
  let raw = null;
  try { raw = await cache(db, `rapraw-${d}-R${R}C${C}`, 120, () => get(`${BASE}/${d}/R${R}/C${C}/rapports-definitifs`)); } catch (e) { raw = null; }
  if (!Array.isArray(raw) || !raw.length) return info;
  const np = info.partants.filter((p) => p.np).map((p) => p.n), nb = info.partants.length - np.length;
  const L = (await db.prepare("SELECT id, sels FROM fm_pubs WHERE jour = ? AND reunion = ? AND course = ? AND statut = 'attente'").bind(jour, R, C).all()).results || [];
  const q = [], X = {};
  for (const p of L) {
    let sels = []; try { sels = JSON.parse(p.sels || '[]'); } catch (e) { sels = []; }
    // reports : la 2e course (partants, arrivée, rapports définitifs), une fois courue
    for (const s of sels) {
      if (s.t !== 'RGP' || !s.c2 || X[s.c2] !== undefined) continue;
      X[s.c2] = null;
      try {
        const i2 = await coursePm(db, jour, R, s.c2);
        if (i2 && (i2.arrivee || []).length) {
          const raw2 = await cache(db, `rapraw-${d}-R${R}C${s.c2}`, 120, () => get(`${BASE}/${d}/R${R}/C${s.c2}/rapports-definitifs`));
          const np2 = i2.partants.filter((x) => x.np).map((x) => x.n);
          if (Array.isArray(raw2) && raw2.length) X[s.c2] = { raw: raw2, np: np2, arrivee: i2.arrivee, nb: i2.partants.length - np2.length };
        }
      } catch (e) { X[s.c2] = null; }
    }
    const e = evaluerPub(sels, raw, np, info.arrivee, nb, info.variantes, X);
    if (e) q.push(db.prepare("UPDATE fm_pubs SET statut = 'calcule', mise = ?, gains = ?, detail = ? WHERE id = ?").bind(e.mise, e.gains, JSON.stringify(e.detail), p.id));
  }
  if (q.length) await db.batch(q);
  return info;
}

// Bilan en euros d'un ou plusieurs membres sur une période (null = depuis le début, 'AAAA-MM' = un mois)
export async function bilans(db, ids, mois) {
  if (!ids.length) return {};
  const ph = ids.map(() => '?').join(',');
  const f = mois ? 'AND substr(jour, 1, 7) = ?' : '';
  const r = await db.prepare(`SELECT user_id, COUNT(*) AS n, SUM(mise) AS mise, SUM(gains) AS gains FROM fm_pubs WHERE statut = 'calcule' AND user_id IN (${ph}) ${f} GROUP BY user_id`).bind(...ids, ...(mois ? [mois] : [])).all();
  const out = {};
  for (const x of r.results || []) { const m = Math.round((x.mise || 0) * 100) / 100, g = Math.round((x.gains || 0) * 100) / 100; out[x.user_id] = { pubs: x.n, mise: m, gains: g, net: Math.round((g - m) * 100) / 100 }; }
  return out;
}

// ---------- Vitrine des pronostiqueurs : statistiques par type de jeu et classement (04/12/2026) ----------
export const FAMILLES = [
  ['simple', 'Simple gagnant et placé', ['CDJ', 'SGP', 'SG', 'SP']], ['report', 'Report', ['RGP']], ['couple', 'Couplé', ['CG', 'CP', 'CO']], ['dq', '2 sur 4', ['DQ']],
  ['trio', 'Trio', ['TR', 'TO']], ['multi', 'Multi', ['MU']], ['tierce', 'Tiercé', ['TI']], ['quarte', 'Quarté+', ['QU']], ['quinte', 'Quinté+', ['QN']],
  ['ticket', 'Tickets', ['TK']],
];
const r2 = (x) => Math.round((x || 0) * 100) / 100;
// Statistiques d'un pronostiqueur : par famille de jeu, nombre de courses, gagnants, mise, gains, net, période
export async function statsPronostiqueur(db, uid) {
  const rows = (await db.prepare("SELECT jour, detail FROM fm_pubs WHERE user_id = ? AND statut = 'calcule' ORDER BY jour").bind(uid).all()).results || [];
  const F = {}; FAMILLES.forEach(([k, nom]) => { F[k] = { cle: k, nom, courses: 0, gagnantes: 0, mise: 0, gains: 0, du: null, au: null }; });
  for (const p of rows) {
    let det = []; try { det = JSON.parse(p.detail || '[]') || []; } catch (e) { det = []; }
    const vu = {};
    for (const d of det) {
      if (!d || d.mise == null) continue;
      const fam = FAMILLES.find((f) => f[2].includes(d.t)); if (!fam) continue;
      const x = F[fam[0]];
      x.mise += d.mise || 0; x.gains += d.gains || 0;
      if (!vu[fam[0]]) { vu[fam[0]] = { g: 0 }; x.courses++; x.du = x.du || p.jour; x.au = p.jour; }
      vu[fam[0]].g += d.gains || 0;
    }
    Object.keys(vu).forEach((k) => { if (vu[k].g > 0) F[k].gagnantes++; });
  }
  const L = Object.values(F).filter((x) => x.courses).map((x) => ({ ...x, mise: r2(x.mise), gains: r2(x.gains), net: r2(x.gains - x.mise) }));
  const tot = L.reduce((a, x) => ({ mise: a.mise + x.mise, gains: a.gains + x.gains }), { mise: 0, gains: 0 });
  return { familles: L, total: { courses: rows.length, mise: r2(tot.mise), gains: r2(tot.gains), net: r2(tot.gains - tot.mise), du: rows.length ? rows[0].jour : null, au: rows.length ? rows[rows.length - 1].jour : null } };
}

// Bornes de la semaine (lundi-dimanche) et du mois d'un jour AAAA-MM-JJ
function bornes(jour) {
  const d = new Date(jour + 'T12:00:00Z'), w = (d.getUTCDay() + 6) % 7;
  const lun = new Date(d.getTime() - w * 86400000), dim = new Date(lun.getTime() + 6 * 86400000);
  const iso = (x) => x.toISOString().slice(0, 10);
  const fin = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return { sem: [iso(lun), iso(dim)], mois: [jour.slice(0, 8) + '01', iso(fin)] };
}
export const MINIMA = { jour: 3, semaine: 10, mois: 20 };
// Classement : ce que rapporte chaque euro misé, avec mise et net ; minimum de fiches (publications calculées avec mise)
export async function classementVitrine(db, auj) {
  const dj = auj;
  const b = bornes(auj);
  const periode = async (du, au, min) => {
    const r = (await db.prepare(`SELECT p.user_id, u.pseudo, COUNT(*) AS n, SUM(p.mise) AS mise, SUM(p.gains) AS gains FROM fm_pubs p JOIN users u ON u.id = p.user_id
      WHERE p.statut = 'calcule' AND p.mise > 0 AND p.jour BETWEEN ? AND ? AND u.banni = 0 GROUP BY p.user_id`).bind(du, au).all()).results || [];
    const T = r.map((x) => ({ pseudo: x.pseudo, fiches: x.n, mise: r2(x.mise), gains: r2(x.gains), net: r2((x.gains || 0) - (x.mise || 0)), parEuro: x.mise ? Math.round((x.gains / x.mise) * 100) / 100 : 0 }));
    const classes = T.filter((x) => x.fiches >= min).sort((a, c) => c.parEuro - a.parEuro || c.net - a.net || c.fiches - a.fiches);
    const attente = T.filter((x) => x.fiches < min).sort((a, c) => c.fiches - a.fiches);
    return { du, au, minimum: min, classes, attente };
  };
  const semDu = [b.sem[0], auj.slice(0,8)+'01', auj.slice(0,4)+'-01-01'].sort().pop();
  const precM = new Date(Date.UTC(+auj.slice(0,4), +auj.slice(5,7)-2, 15)).toISOString().slice(0,10), bp = bornes(precM);
  return { jour: await periode(dj, dj, MINIMA.jour), semaine: await periode(semDu, b.sem[1], MINIMA.semaine), mois: await periode(b.mois[0], b.mois[1], MINIMA.mois),
    moisPrecedent: await periode(bp.mois[0], bp.mois[1], MINIMA.mois),
    annee: await periode(auj.slice(0,4)+'-01-01', auj.slice(0,4)+'-12-31', MINIMA.mois),
    anneePrecedente: await periode(String(+auj.slice(0,4)-1)+'-01-01', String(+auj.slice(0,4)-1)+'-12-31', MINIMA.mois) };
}

// ---------- Courses étrangères (programme ATG, 05/12/2026) ----------
// Une course ATG présentée comme une course PMU pour les fiches : hippodrome, libellé, heure, partants, arrivée
export async function coursePmInt(db, jour, R, C, ttl = 120) {
  const crs = await courseInt(db, ridDe(jour, R, C), ttl);
  if (!crs) return null;
  const arrivee = crs.partants.filter((p) => p.place > 0).sort((a, b) => a.place - b.place).map((p) => p.n);
  return { hippo: crs.hippo, libelle: crs.nom, heure: crs.heure, discipline: 'Trot', distance: crs.dist, pays: paysDeR(R), paris: crs.paris,
    partants: crs.partants.map((p) => ({ n: p.n, nom: p.cheval, np: p.np, driver: p.driver })), arrivee: crs.resultats ? arrivee : [], _crs: crs };
}
// Évaluation aux vrais rapports ATG (pour 1, mise comprise) : 1 € par pari, non-partant non compté ;
// une combinaison gagnante dont le rapport manque laisse la publication « en attente » (règle n° 3)
export function evaluerPubInt(sels, crs) {
  const R = crs.resultats || {}, np = crs.partants.filter((p) => p.np).map((p) => p.n);
  const arrivee = crs.partants.filter((p) => p.place > 0).sort((a, b) => a.place - b.place).map((p) => p.n);
  const ord = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);
  const dans = (a, b) => a.length === b.length && a.every((n) => b.includes(n));
  const odds = (t, c) => {
    if (t === 'SG') return { o: ((R.SG && R.SG.winners) || []).find((w) => w.number === c[0]), pool: !!R.SG };
    if (t === 'SP') { const W = (R.SP && R.SP.winners) || {}; return { o: [].concat(W.first || [], W.second || [], W.third || []).find((w) => w.number === c[0]), pool: !!R.SP }; }
    const T = { CG: [R.CG, dans], CO: [R.CO, ord], TO: [R.TO, ord] }[t];
    return { o: ((T[0] && T[0].winners) || []).find((w) => Array.isArray(w.combination) && T[1](w.combination, c)), pool: !!T[0] };
  };
  // gagnant d'après l'arrivée (pour ne jamais compter perdant un pari gagnant dont le rapport manque)
  const gagne = (t, c) => t === 'SG' ? arrivee[0] === c[0] : t === 'SP' ? arrivee.slice(0, 3).includes(c[0]) : t === 'CG' ? dans(c, arrivee.slice(0, 2)) : t === 'CO' ? ord(c, arrivee.slice(0, 2)) : t === 'TO' ? ord(c, arrivee.slice(0, 3)) : false;
  let mise = 0, gains = 0, attente = false;
  const detail = sels.map((s) => {
    if (s.t === 'SEL' || s.t === 'BAR') return { t: s.t, ...texteResultat(s, arrivee) };
    const P = [];
    if (s.t === 'CDJ' || s.t === 'SGP') s.ch.forEach((n) => { if (s.j !== 'P') P.push({ t: 'SG', c: [n] }); if (s.j !== 'G') P.push({ t: 'SP', c: [n] }); });
    else if (s.t === 'SG' || s.t === 'SP') s.ch.forEach((n) => P.push({ t: s.t, c: [n] }));
    else if (s.t === 'CG') combis(s.ch, 2).forEach((c) => P.push({ t: 'CG', c }));
    else if (s.t === 'CO') P.push({ t: 'CO', c: s.ch.slice(0, 2) });
    else if (s.t === 'TO') P.push({ t: 'TO', c: s.ch.slice(0, 3) });
    let m = 0, g = 0;
    const L = P.map((p) => {
      if (p.c.some((n) => np.includes(n))) return { t: p.t, c: p.c, r: 0, np: 1 };
      const x = odds(p.t, p.c), r = x.o && x.o.odds ? x.o.odds / 100 : 0;
      if (!r && gagne(p.t, p.c)) attente = true;
      m += 1; g += r;
      return { t: p.t, c: p.c, r: Math.round(r * 100) / 100 };
    });
    mise += m; gains += g;
    return { t: s.t, mise: m, gains: Math.round(g * 100) / 100, paris: L };
  });
  if (attente) return null;
  return { mise, gains: Math.round(gains * 100) / 100, detail };
}
export async function calculerCourseInt(db, jour, R, C) {
  const info = await coursePmInt(db, jour, R, C, 60);
  const L = (await db.prepare("SELECT id, sels FROM fm_pubs WHERE jour = ? AND reunion = ? AND course = ? AND statut = 'attente'").bind(jour, R, C).all()).results || [];
  if (!L.length) return info;
  const auj = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const q = [];
  // course annulée, ou jamais courue : publication close sans mise
  if (!info || info._crs.annulee || (!info._crs.resultats && jour < auj)) {
    for (const p of L) q.push(db.prepare("UPDATE fm_pubs SET statut = 'calcule', mise = 0, gains = 0, detail = ? WHERE id = ?").bind(JSON.stringify([{ t: 'SEL', ok: false, txt: 'Course annulée ou non courue : rien de compté' }]), p.id));
  } else if (info._crs.resultats) {
    for (const p of L) {
      let sels = []; try { sels = JSON.parse(p.sels || '[]'); } catch (e) { sels = []; }
      const e = evaluerPubInt(sels, info._crs);
      if (e) q.push(db.prepare("UPDATE fm_pubs SET statut = 'calcule', mise = ?, gains = ?, detail = ? WHERE id = ?").bind(e.mise, e.gains, JSON.stringify(e.detail), p.id));
    }
  }
  if (q.length) await db.batch(q);
  return info;
}
// Programme d'un pays étranger pour le formulaire : réunions (hippodromes) et numéros de course
export async function programmeFiches(db, pays, jour) {
  const C = (await db.prepare('SELECT rid, hippo, num FROM ai_courses WHERE pays = ? AND jour = ? ORDER BY hippo, num').bind(pays, jour).all()).results || [];
  const R = {};
  for (const c of C) {
    const t = +String(c.rid).split('_')[1], num = c.num || +String(c.rid).split('_')[2];
    const k = PAYS_CODE[pays] * 1000 + t;
    (R[k] = R[k] || { r: k, h: c.hippo || '?', courses: [] }).courses.push(num);
  }
  return Object.values(R).map((x) => ({ ...x, courses: x.courses.sort((a, b) => a - b) }));
}
